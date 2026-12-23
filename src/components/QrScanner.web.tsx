import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { Text } from './Text';
import { styles } from './ui';

export function QrScanner({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const report = useRef(onCode);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    report.current = onCode;
  });
  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
      if (stopped || !video.current) return stop();
      const element = video.current;
      element.srcObject = stream;
      await element.play();
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      timer = setInterval(() => {
        const { videoWidth: w, videoHeight: h } = element;
        if (!w) return;
        Object.assign(canvas.canvas, { width: w, height: h });
        canvas.drawImage(element, 0, 0);
        const hit = jsQR(canvas.getImageData(0, 0, w, h).data, w, h);
        if (hit?.data) report.current(hit.data);
      }, 250);
    })().catch((e) => {
      console.warn('No camera:', e);
      if (!stopped) setProblem(true);
    });
    return stop;
  }, []);
  if (problem) return <Text style={styles.text}>The camera cannot be used here. Paste the code below instead.</Text>;
  return <video ref={video} muted playsInline style={{ width: '100%', height: 300, objectFit: 'cover', borderRadius: 10 }} />;
}
