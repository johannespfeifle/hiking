/* global Buffer, __dirname */
// Draws the symbols of our own map and packs them into one picture: node scripts/map/symbols.js
// Needs Playwright (npm install --no-save playwright), because the browser draws them. Colors: src/lib/hikingMap.ts.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const COLORS = {
  forestEdge: '#7fb35c', building: '#0c0c0c', rock: '#6f757c', waterEdge: '#0a84c4', rail: '#cc1c1c', text: '#141414', halo: '#ffffff',
};
/** Every third row and column of the mesh above the mountains of the black map is black. It is as fine as each screen allows: 3 pixels per point on an iPhone. */
const MESH = { size: 24, every: 3, ratio: { 1: 1, 2: 3 } };
/** The black map needs only these, each in one tone. They are in the same picture, as "peak-black" and so on. */
const ON_BLACK = { peak: '#eeeeee', hut: '#eeeeee', station: '#eeeeee', box: '#8a8a8a' };
const target = path.join(__dirname, '../../public/map');

/** Runs in the browser. Pictures are twice as large as they are shown. */
function mapIcons(c) {
  const draw = (w, h, paint) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w * 2, height: h * 2 });
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.scale(2, 2); g.lineCap = 'butt';
    paint(g);
    return g.getImageData(0, 0, w * 2, h * 2);
  };
  const plus = (g, x, y, r, width) => { g.lineWidth = width; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); g.stroke(); };
  const ring = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); };
  return {
    orchard: draw(14, 14, (g) => { g.fillStyle = c.forestEdge; for (const [x, y] of [[3.5, 3.5], [10.5, 10.5]]) { ring(g, x, y, 1.5); g.fill(); } }),
    graves: draw(14, 14, (g) => { g.strokeStyle = c.text; plus(g, 3.5, 3.5, 2, 0.8); plus(g, 10.5, 10.5, 2, 0.8); }),
    cross: draw(9, 9, (g) => { g.strokeStyle = c.halo; plus(g, 4.5, 4.5, 4, 2.6); g.strokeStyle = c.text; plus(g, 4.5, 4.5, 3, 1.1); }),
    chapel: draw(11, 15, (g) => { g.fillStyle = c.halo; g.fillRect(1.5, 7, 8, 8); g.fillStyle = c.text; g.fillRect(2.5, 8, 6, 6); g.strokeStyle = c.text; plus(g, 5.5, 4, 2.8, 1.2); g.fillRect(4.9, 4, 1.2, 5); }),
    church: draw(14, 14, (g) => { g.fillStyle = c.halo; ring(g, 7, 7, 6); g.fill(); g.strokeStyle = c.text; g.lineWidth = 1.3; ring(g, 7, 7, 4.8); g.stroke(); g.fillStyle = c.text; ring(g, 7, 7, 1.7); g.fill(); }),
    mast: draw(11, 11, (g) => { g.fillStyle = c.halo; ring(g, 5.5, 5.5, 5); g.fill(); g.strokeStyle = c.text; g.lineWidth = 1; ring(g, 5.5, 5.5, 4); g.stroke(); g.beginPath(); g.moveTo(3, 3); g.lineTo(8, 8); g.moveTo(8, 3); g.lineTo(3, 8); g.stroke(); }),
    hut: draw(11, 10, (g) => { g.fillStyle = c.halo; g.fillRect(0, 0, 11, 10); g.fillStyle = c.building; g.fillRect(1.5, 2, 8, 6); }),
    scree: draw(64, 64, (g) => {
      // Scattered dots that keep a distance from each other, also across the edges of the pattern.
      let seed = 11;
      const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const gap = (a, b) => Math.min(Math.abs(a - b), 64 - Math.abs(a - b)), dots = [];
      for (let i = 0; i < 1500 && dots.length < 130; i++) {
        const [x, y] = [random() * 64, random() * 64];
        if (dots.every(([a, b]) => Math.hypot(gap(a, x), gap(b, y)) > 3.6)) dots.push([x, y]);
      }
      g.fillStyle = c.rock;
      for (const [x, y] of dots) for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) { ring(g, x + dx, y + dy, 0.5 + ((x * 7) % 1) * 0.25); g.fill(); }
    }),
    peak: draw(9, 9, (g) => { g.strokeStyle = c.text; g.lineWidth = 1.2; g.beginPath(); g.moveTo(2, 2); g.lineTo(7, 7); g.moveTo(7, 2); g.lineTo(2, 7); g.stroke(); }),
    station: draw(13, 9, (g) => { g.fillStyle = c.halo; g.fillRect(0, 0, 13, 9); g.strokeStyle = c.rail; g.lineWidth = 1.6; g.strokeRect(1.3, 1.3, 10.4, 6.4); }),
    hospital: draw(17, 17, (g) => { g.fillStyle = c.halo; g.fillRect(0, 0, 17, 17); g.fillStyle = c.waterEdge; g.fillRect(1, 1, 15, 15); g.fillStyle = '#fff'; g.fillRect(4.6, 4, 2.2, 9); g.fillRect(10.2, 4, 2.2, 9); g.fillRect(5, 7.4, 7, 2.2); }),
    box: draw(16, 16, (g) => { g.fillStyle = c.halo; g.fillRect(0.5, 0.5, 15, 15); g.strokeStyle = c.text; g.lineWidth = 1; g.strokeRect(1, 1, 14, 14); }),
  };
}

/** Runs in the browser: all symbols next to each other, for screens with `scale` pixels per point. */
function pack([icons, colors, onBlack, scale, mesh]) {
  const drawn = new Function(`${icons}; return mapIcons`)();
  const images = drawn(colors);
  for (const [name, tone] of Object.entries(onBlack)) {
    images[`${name}-black`] = drawn({ ...Object.fromEntries(Object.keys(colors).map((key) => [key, tone])), halo: '#000000' })[name];
  }
  const width = Object.values(images).reduce((sum, i) => sum + i.width + 4, 0);
  const sheet = document.createElement('canvas');
  const end = Math.ceil((width * scale) / 2);
  sheet.width = end + mesh.size;
  sheet.height = ((Math.max(...Object.values(images).map((i) => i.height)) + 2) * scale) / 2;
  const g = sheet.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const places = {};
  let x = 0;
  for (const [name, image] of Object.entries(images)) {
    const one = document.createElement('canvas');
    one.width = image.width;
    one.height = image.height;
    one.getContext('2d').putImageData(image, 0, 0);
    const at = { x: (x * scale) / 2, y: 0, width: (image.width * scale) / 2, height: (image.height * scale) / 2 };
    g.drawImage(one, at.x, 0, at.width, at.height);
    places[name] = { ...at, pixelRatio: scale };
    // The frame of road numbers grows with its text, but its line stays thin.
    if (name.startsWith('box')) {
      Object.assign(places[name], { stretchX: [[4 * scale, 12 * scale]], stretchY: [[4 * scale, 12 * scale]], content: [2, 2, 14, 14].map((v) => v * scale) });
    }
    x += image.width + 4;
  }
  g.fillStyle = '#000';
  for (let i = mesh.every - 1; i < mesh.size; i += mesh.every) { g.fillRect(end + i, 0, 1, mesh.size); g.fillRect(end, i, mesh.size, 1); }
  places.mesh = { x: end, y: 0, width: mesh.size, height: mesh.size, pixelRatio: mesh.ratio[scale] };
  return [sheet.toDataURL('image/png').split(',')[1], places];
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const scale of [1, 2]) {
    const [picture, places] = await page.evaluate(pack, [mapIcons.toString(), COLORS, ON_BLACK, scale, MESH]);
    const file = path.join(target, `symbols${scale === 2 ? '@2x' : ''}`);
    fs.writeFileSync(`${file}.png`, Buffer.from(picture, 'base64'));
    fs.writeFileSync(`${file}.json`, JSON.stringify(places));
  }
  await browser.close();
})();
