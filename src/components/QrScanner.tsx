import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect } from 'react';
import { Text } from './Text';
import { styles } from './ui';

/** The camera is only on while this is shown. */
export function QrScanner({ onCode }: { onCode: (text: string) => void }) {
  const [permission, request] = useCameraPermissions();
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void request();
  }, [permission, request]);
  if (!permission?.granted) {
    return <Text style={styles.text}>Allow the camera for this app to scan the code, or paste the code below.</Text>;
  }
  return (
    <CameraView
      style={{ height: 300, borderRadius: 10, overflow: 'hidden' }}
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onBarcodeScanned={({ data }) => onCode(data)}
    />
  );
}
