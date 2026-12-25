import { pack, unpack } from '../lib/signal';
import type { Pipe } from '../lib/sync';
import { RTCPeerConnection } from './rtc';

/**
 * A direct, encrypted connection between two devices in the same network. For that, each needs the code of the other one, which
 * holds its addresses and the fingerprint of its encryption key. They get there by QR codes, or encrypted through relay.ts.
 */
export interface Link {
  /** What the other device has to know about this one. */
  code: string;
  /** Only on the device that began: takes the code of the other one. */
  accept: (code: string) => Promise<void>;
  /** Resolves once both devices are connected. */
  connected: Promise<Pipe>;
  close: () => void;
}

const CHUNK = 16_000;
const MAX_WAITING = 1 << 20;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Long texts are cut into pieces. The first character tells whether more follows. */
function toPipe(channel: any, peer: any): Pipe {
  let parts: string[] = [];
  const early: string[] = [];
  let onText = (text: string): void => {
    early.push(text);
  };
  let onClose = (_: Error) => {};
  const lost = () => onClose(new Error('The connection was lost. Nothing was changed by halves, so just sync again.'));
  channel.addEventListener('message', ({ data }: { data: string }) => {
    parts.push(data.slice(1));
    if (data[0] === '+') return;
    const text = parts.join('');
    parts = [];
    onText(text);
  });
  channel.addEventListener('close', lost);
  peer.addEventListener('connectionstatechange', () => {
    if (peer.connectionState === 'failed') lost();
  });
  return {
    async send(text) {
      // Pure ASCII, so that no character is cut in half. JSON reads \u codes as the same text.
      const ascii = text.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
      for (let at = 0; at < ascii.length; at += CHUNK) {
        while (channel.readyState === 'open' && channel.bufferedAmount > MAX_WAITING) await pause(20);
        if (channel.readyState !== 'open') throw new Error('The connection was lost.');
        channel.send((at + CHUNK < ascii.length ? '+' : '.') + ascii.slice(at, at + CHUNK));
      }
    },
    receive(text, close) {
      onText = text;
      onClose = close;
      early.splice(0).forEach(text);
    },
  };
}

/** Waits until the device has collected its own network addresses. */
async function gathered(peer: any) {
  for (let waited = 0; peer.iceGatheringState !== 'complete' && waited < 4000; waited += 50) await pause(50);
  return pack({ type: peer.localDescription.type, sdp: peer.localDescription.sdp });
}

/** Without a code, this device begins. With the code of the other device, it answers. */
export async function link(otherCode?: string): Promise<Link> {
  const offer = otherCode === undefined ? null : unpack(otherCode);
  if (offer?.type === 'answer') throw new Error('Scan the code of the device that began.');
  // No servers in the list: only addresses in the own network are used.
  const peer: any = new RTCPeerConnection({ iceServers: [] });
  const opened = (channel: any, done: (pipe: Pipe) => void) => {
    const pipe = toPipe(channel, peer);
    if (channel.readyState === 'open') done(pipe);
    else channel.addEventListener('open', () => done(pipe));
  };
  let fail = (_: Error) => {};
  const connected = new Promise<Pipe>((resolve, reject) => {
    fail = reject;
    if (offer) peer.addEventListener('datachannel', (e: any) => opened(e.channel, resolve));
    else opened(peer.createDataChannel('sync'), resolve);
  });
  connected.catch(() => {});
  try {
    if (offer) await peer.setRemoteDescription(offer);
    await peer.setLocalDescription(offer ? await peer.createAnswer() : await peer.createOffer({}));
    return {
      code: await gathered(peer),
      connected,
      async accept(code) {
        const answer = unpack(code);
        if (answer.type !== 'answer') throw new Error('Scan the code that the other device shows after scanning yours.');
        await peer.setRemoteDescription(answer);
        setTimeout(
          () => fail(new Error('The devices could not reach each other. Connect both to the same Wi-Fi, or to the hotspot of the phone. Guest networks often block this.')),
          25_000,
        );
      },
      close: () => {
        fail(new Error('Cancelled'));
        peer.close();
      },
    };
  } catch (e) {
    peer.close();
    throw e;
  }
}
