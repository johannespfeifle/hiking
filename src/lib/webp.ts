/**
 * Reads lossless WebP pictures, the format of the height tiles. React Native cannot hand over the pixels of a picture, and browsers may change
 * them a little on purpose, against tracking. A height would then be some hundred metres off.
 * Follows https://developers.google.com/speed/webp/docs/webp_lossless_bitstream_specification. Not for pictures with loss.
 */

export interface Pixels {
  width: number;
  height: number;
  /** One number for each pixel: alpha, red, green and blue, from the highest to the lowest byte. */
  argb: Uint32Array;
}

const broken = () => new Error('Broken height tile');

/** Finds the lossless picture in the file. */
function pictureIn(file: Uint8Array): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 20 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) throw new Error('Not a WebP');
  for (let at = 12; at + 8 <= file.length; ) {
    const length = view.getUint32(at + 4, true);
    if (view.getUint32(at) === 0x5650384c) {
      if (at + 8 + length > file.length) throw broken();
      return file.subarray(at + 8, at + 8 + length);
    }
    at += 8 + length + (length & 1);
  }
  throw new Error('Not a lossless WebP');
}

/** Hands out bits, the lowest of each byte first. */
class Bits {
  private at = 0;
  private held = 0;
  private count = 0;
  private data: Uint8Array;
  constructor(data: Uint8Array) {
    this.data = data;
  }

  /** The next bits without taking them, at most 15. Behind the end there are only zeros. */
  peek(n: number): number {
    while (this.count < n) {
      if (this.at > this.data.length + 8) throw broken();
      this.held |= (this.data[this.at++] ?? 0) << this.count;
      this.count += 8;
    }
    return this.held & ((1 << n) - 1);
  }
  skip(n: number) {
    this.held >>>= n;
    this.count -= n;
  }
  read(n: number): number {
    if (n > 15) {
      const low = this.read(15);
      return low + this.read(n - 15) * 32768;
    }
    const value = this.peek(n);
    this.skip(n);
    return value;
  }
}

const FAST = 8;
/** A prefix code. `fast` answers for up to 8 bits at once: the symbol times 16 plus its length, or 0 for longer ones. */
interface Code {
  /** The only symbol, which takes no bits, or -1. */
  only: number;
  fast: Uint16Array;
  counts: Uint16Array;
  symbols: Uint16Array;
}

function makeCode(lengths: Uint8Array): Code {
  const counts = new Uint16Array(16);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const starts = new Uint16Array(17);
  let space = 0;
  for (let l = 1; l < 16; l++) {
    starts[l + 1] = starts[l] + counts[l];
    space += counts[l] * 2 ** (15 - l);
  }
  const symbols = new Uint16Array(starts[16]);
  const next = starts.slice();
  lengths.forEach((l, symbol) => l && (symbols[next[l]++] = symbol));
  if (symbols.length < 2) return { only: symbols[0] ?? 0, fast: new Uint16Array(0), counts, symbols };
  if (space !== 32768) throw broken();
  const fast = new Uint16Array(1 << FAST);
  let code = 0;
  let index = 0;
  for (let l = 1; l <= FAST; l++) {
    for (let k = 0; k < counts[l]; k++, code++) {
      let reversed = 0;
      for (let b = 0; b < l; b++) if (code & (1 << b)) reversed |= 1 << (l - 1 - b);
      for (let i = reversed; i < 1 << FAST; i += 1 << l) fast[i] = symbols[index] * 16 + l;
      index++;
    }
    code *= 2;
  }
  return { only: -1, fast, counts, symbols };
}

function readSymbol(bits: Bits, code: Code): number {
  if (code.only >= 0) return code.only;
  const ahead = bits.peek(15);
  const hit = code.fast[ahead & ((1 << FAST) - 1)];
  if (hit) {
    bits.skip(hit & 15);
    return hit >> 4;
  }
  let value = 0;
  let first = 0;
  let index = 0;
  for (let l = 1; l < 16; l++) {
    value |= (ahead >> (l - 1)) & 1;
    const count = code.counts[l];
    if (value - first < count) {
      bits.skip(l);
      return code.symbols[index + value - first];
    }
    index += count;
    first = (first + count) * 2;
    value *= 2;
  }
  throw broken();
}

const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function readCode(bits: Bits, size: number): Code {
  const lengths = new Uint8Array(size);
  if (bits.read(1)) {
    const two = bits.read(1);
    const symbols = [bits.read(bits.read(1) ? 8 : 1)];
    if (two) symbols.push(bits.read(8));
    for (const s of symbols) {
      if (s >= size) throw broken();
      lengths[s] = 1;
    }
    return makeCode(lengths);
  }
  const forLengths = new Uint8Array(19);
  const n = 4 + bits.read(4);
  for (let i = 0; i < n; i++) forLengths[LENGTH_ORDER[i]] = bits.read(3);
  const code = makeCode(forLengths);
  let left = bits.read(1) ? 2 + bits.read(2 + 2 * bits.read(3)) : size;
  let last = 8;
  for (let i = 0; i < size && left > 0; left--) {
    const s = readSymbol(bits, code);
    if (s < 16) {
      lengths[i++] = s;
      if (s) last = s;
      continue;
    }
    const times = s === 16 ? 3 + bits.read(2) : s === 17 ? 3 + bits.read(3) : 11 + bits.read(7);
    if (i + times > size) throw broken();
    if (s === 16) lengths.fill(last, i, i + times);
    i += times;
  }
  return makeCode(lengths);
}

/** The nearest pixels before this one have short names. Each entry: how many pixels to the left, and how many rows up. */
const NEAR = (
  '01 10 11 -11 02 20 12 -12 21 -21 22 -22 03 30 13 -13 31 -31 23 -23 32 -32 04 40 14 -14 41 -41 33 -33 24 -24 42 -42 05 34 -34 43 -43 50 15 ' +
  '-15 51 -51 25 -25 52 -52 44 -44 35 -35 53 -53 06 60 16 -16 61 -61 26 -26 62 -62 45 -45 54 -54 36 -36 63 -63 07 70 17 -17 55 -55 71 -71 46 ' +
  '-46 64 -64 27 -27 72 -72 37 -37 73 -73 56 -56 65 -65 80 47 -47 74 -74 81 82 66 -66 83 57 -57 75 -75 84 67 -67 76 -76 85 77 -77 86 87'
).split(' ').map((s) => [Number(s.slice(0, -1)), Number(s.slice(-1))]);

/** Lengths and distances come as a class and some more bits. */
function readLong(bits: Bits, symbol: number): number {
  if (symbol < 4) return symbol + 1;
  const more = (symbol - 2) >> 1;
  return (2 + (symbol & 1)) * 2 ** more + bits.read(more) + 1;
}

const PALETTE = 2328; // 280 + 2^11

/** What an iPhone needs a quarter of a second for is done in small steps, so that the screen still answers in between. */
type Work = (from: number, to: number) => void;
const STEP = 8; // rows
const TIME = 8; // ms
async function inSteps(rows: number, work: Work) {
  let since = Date.now();
  for (let y = 0; y < rows; y += STEP) {
    if (Date.now() - since > TIME) {
      await new Promise((ok) => setTimeout(ok));
      since = Date.now();
    }
    work(y, Math.min(rows, y + STEP));
  }
}

async function readImage(bits: Bits, width: number, height: number, main: boolean): Promise<Uint32Array> {
  const cacheBits = bits.read(1) ? bits.read(4) : 0;
  if (cacheBits > 11) throw broken();
  const cache = new Uint32Array(cacheBits ? 1 << cacheBits : 0);
  let blockBits = 0;
  let blocks: Uint32Array | null = null;
  let groups = 1;
  if (main && bits.read(1)) {
    blockBits = bits.read(3) + 2;
    blocks = await readImage(bits, sized(width, blockBits), sized(height, blockBits), false);
    for (let i = 0; i < blocks.length; i++) {
      blocks[i] = (blocks[i] >>> 8) & 0xffff;
      groups = Math.max(groups, blocks[i] + 1);
    }
  }
  const codes: Code[] = [];
  for (let g = 0; g < groups; g++) {
    for (const size of [Math.min(PALETTE, 280 + cache.length), 256, 256, 256, 40]) codes.push(readCode(bits, size));
  }
  const across = sized(width, blockBits);
  const out = new Uint32Array(width * height);
  let at = 0;
  let cached = 0;
  const remember = (until: number) => {
    if (cache.length) for (; cached < until; cached++) cache[Math.imul(0x1e35a7bd, out[cached]) >>> (32 - cacheBits)] = out[cached];
  };
  await inSteps(height, (_, to) => {
    while (at < to * width) {
      const x = at % width;
      const group = blocks ? blocks[((at / width) >> blockBits) * across + (x >> blockBits)] * 5 : 0;
      const green = readSymbol(bits, codes[group]);
      if (green < 256) {
        const red = readSymbol(bits, codes[group + 1]);
        const blue = readSymbol(bits, codes[group + 2]);
        const alpha = readSymbol(bits, codes[group + 3]);
        out[at++] = (alpha << 24) | (red << 16) | (green << 8) | blue;
      } else if (green < 280) {
        const length = readLong(bits, green - 256);
        const code = readLong(bits, readSymbol(bits, codes[group + 4]));
        const near = NEAR[code - 1];
        const back = near ? Math.max(1, near[1] * width + near[0]) : code - 120;
        if (back > at || at + length > out.length) throw broken();
        for (let k = 0; k < length; k++, at++) out[at] = out[at - back];
      } else {
        remember(at);
        if (green - 280 >= cache.length) throw broken();
        out[at++] = cache[green - 280];
      }
    }
  });
  return out;
}

const sized = (n: number, bits: number) => (n + (1 << bits) - 1) >> bits;

/** Adds each of the four bytes on its own. */
const add = (a: number, b: number) =>
  ((((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0)) & 0xff00ff00) | (((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff);
const average = (a: number, b: number) => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0;
const byte = (v: number, shift: number) => (v >>> shift) & 255;
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const each = (f: (shift: number) => number) => ((f(24) << 24) | (f(16) << 16) | (f(8) << 8) | f(0)) >>> 0;

function select(left: number, top: number, corner: number): number {
  let [toLeft, toTop] = [0, 0];
  for (let s = 0; s < 32; s += 8) {
    toLeft += Math.abs(byte(top, s) - byte(corner, s));
    toTop += Math.abs(byte(left, s) - byte(corner, s));
  }
  return toLeft < toTop ? left : top;
}

function predict(mode: number, left: number, top: number, right: number, corner: number): number {
  switch (mode) {
    case 1: return left;
    case 2: return top;
    case 3: return right;
    case 4: return corner;
    case 5: return average(average(left, right), top);
    case 6: return average(left, corner);
    case 7: return average(left, top);
    case 8: return average(corner, top);
    case 9: return average(top, right);
    case 10: return average(average(left, corner), average(top, right));
    case 11: return select(left, top, corner);
    case 12: return each((s) => clamp(byte(left, s) + byte(top, s) - byte(corner, s)));
    case 13: {
      const middle = average(left, top);
      return each((s) => clamp(byte(middle, s) + Math.trunc((byte(middle, s) - byte(corner, s)) / 2)));
    }
    default: return 0xff000000;
  }
}

const signed = (v: number) => (v << 24) >> 24;

type Change = (pixels: Uint32Array) => Promise<Uint32Array>;

/** Reads what was done to the picture to make it smaller. Returns how to undo it. */
async function readChange(bits: Bits, width: number, height: number): Promise<{ undo: Change; width: number }> {
  const inPlace = (work: (p: Uint32Array) => Work): Change => async (p) => {
    await inSteps(height, work(p));
    return p;
  };
  const type = bits.read(2);
  if (type === 2) {
    const undo = inPlace((p) => (from, to) => {
      for (let i = from * width; i < to * width; i++) {
        const green = byte(p[i], 8);
        p[i] = (p[i] & 0xff00ff00) | (((p[i] & 0x00ff00ff) + (green << 16) + green) & 0x00ff00ff);
      }
    });
    return { undo, width };
  }
  if (type === 3) {
    const size = bits.read(8) + 1;
    const palette = await readImage(bits, size, 1, false);
    for (let i = 1; i < size; i++) palette[i] = add(palette[i], palette[i - 1]);
    const pack = size <= 2 ? 3 : size <= 4 ? 2 : size <= 16 ? 1 : 0;
    const packed = sized(width, pack);
    const depth = 8 >> pack;
    const undo: Change = async (p) => {
      const out = new Uint32Array(width * height);
      for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i++) {
          const group = byte(p[y * packed + (x >> pack)], 8);
          out[i] = palette[(group >> ((x & ((1 << pack) - 1)) * depth)) & ((1 << depth) - 1)] ?? 0;
        }
      }
      return out;
    };
    return { undo, width: packed };
  }
  const blockBits = bits.read(3) + 2;
  const across = sized(width, blockBits);
  const blocks = await readImage(bits, across, sized(height, blockBits), false);
  if (type === 1) {
    const undo = inPlace((p) => (from, to) => {
      for (let y = from, i = from * width; y < to; y++) {
        for (let x = 0; x < width; x++, i++) {
          const m = blocks[(y >> blockBits) * across + (x >> blockBits)];
          const v = p[i];
          const green = signed(byte(v, 8));
          const red = (byte(v, 16) + ((signed(byte(m, 0)) * green) >> 5)) & 255;
          const blue = (byte(v, 0) + ((signed(byte(m, 8)) * green) >> 5) + ((signed(byte(m, 16)) * signed(red)) >> 5)) & 255;
          p[i] = (v & 0xff00ff00) | (red << 16) | blue;
        }
      }
    });
    return { undo, width };
  }
  const undo = inPlace((p) => (from, to) => {
    if (from === 0) {
      p[0] = add(p[0], 0xff000000);
      for (let x = 1; x < width; x++) p[x] = add(p[x], p[x - 1]);
    }
    const first = Math.max(1, from);
    for (let y = first, i = first * width; y < to; y++) {
      p[i] = add(p[i], p[i - width]);
      i++;
      for (let x = 1; x < width; x++, i++) {
        const mode = byte(blocks[(y >> blockBits) * across + (x >> blockBits)], 8) & 15;
        // At the right edge, the pixel after the top one is the first of this row, which is what the format says.
        p[i] = add(p[i], predict(mode, p[i - 1], p[i - width], p[i - width + 1], p[i - width - 1]));
      }
    }
  });
  return { undo, width };
}

export async function decodeWebP(file: Uint8Array): Promise<Pixels> {
  const bits = new Bits(pictureIn(file));
  if (bits.read(8) !== 0x2f) throw broken();
  const width = bits.read(14) + 1;
  const height = bits.read(14) + 1;
  bits.read(1); // Whether it is transparent anywhere.
  if (bits.read(3) !== 0) throw broken();
  const undos: Change[] = [];
  let stored = width;
  while (bits.read(1)) {
    if (undos.length === 4) throw broken();
    const change = await readChange(bits, stored, height);
    undos.push(change.undo);
    stored = change.width;
  }
  let argb = await readImage(bits, stored, height, true);
  for (const undo of undos.reverse()) argb = await undo(argb);
  return { width, height, argb };
}
