import createQr from 'qrcode-generator';
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** Black on white, since many scanners cannot read inverted codes. */
export function QrCode({ text, size = 280 }: { text: string; size?: number }) {
  const { count, path } = useMemo(() => {
    const qr = createQr(0, 'L');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x},${y}h1v1h-1z`;
    return { count: n, path: d };
  }, [text]);
  return (
    <View accessible accessibilityLabel="Code for the other device" style={{ backgroundColor: '#fff', padding: 16, alignSelf: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${count} ${count}`}>
        <Path d={path} fill="#000" />
      </Svg>
    </View>
  );
}
