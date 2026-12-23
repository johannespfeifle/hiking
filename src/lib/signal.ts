/**
 * Two devices need to know each other's address to connect directly. Normally a server passes
 * that on. Here a QR code does, so it only holds what cannot be left out of a full description.
 */
export interface Description {
  type: 'offer' | 'answer';
  sdp: string;
}

const PREFIX = 'HIKE1';
const MAX_ADDRESSES = 6;

export function pack({ type, sdp }: Description): string {
  const value = (key: string) => {
    const found = sdp.match(new RegExp(`^a=${key}:(.+?)\\r?$`, 'm'));
    if (!found) throw new Error('The connection could not be prepared.');
    return found[1].trim();
  };
  const addresses = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)]
    .map(([, host, port]) => `${host}/${port}`)
    // IPv4 first, since every home network has it.
    .sort((a, b) => Number(a.includes(':')) - Number(b.includes(':')))
    .slice(0, MAX_ADDRESSES);
  if (addresses.length === 0) throw new Error('No network found. Connect both devices to the same Wi-Fi.');
  const fingerprint = value('fingerprint').replace(/^sha-256 /i, '').replace(/:/g, '');
  return [PREFIX, type === 'offer' ? 'o' : 'a', value('ice-ufrag'), value('ice-pwd'), fingerprint, ...addresses].join(' ');
}

export function unpack(text: string): Description {
  const [prefix, kind, ufrag, pwd, fingerprint, ...addresses] = text.trim().split(/\s+/);
  const valid =
    prefix === PREFIX && (kind === 'o' || kind === 'a') && /^[\w+/-]{4,256}$/.test(ufrag) && /^[\w+/-]{22,256}$/.test(pwd) &&
    /^[0-9A-F]{64}$/i.test(fingerprint) && addresses.length > 0 && addresses.every((a) => /^[\w.:-]+\/\d{1,5}$/.test(a));
  if (!valid) throw new Error('This is not a sync code of this app.');
  const lines = [
    'v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...addresses.map((a, i) => {
      const [host, port] = a.split('/');
      return `a=candidate:${i + 1} 1 udp ${2113937151 - i} ${host} ${port} typ host`;
    }),
    'a=end-of-candidates',
    `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${fingerprint.toUpperCase().match(/../g)!.join(':')}`,
    `a=setup:${kind === 'o' ? 'actpass' : 'active'}`,
    'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144',
  ];
  return { type: kind === 'o' ? 'offer' : 'answer', sdp: `${lines.join('\r\n')}\r\n` };
}
