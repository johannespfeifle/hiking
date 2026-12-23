import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { QrCode } from '../components/QrCode';
import { QrScanner } from '../components/QrScanner';
import { Text } from '../components/Text';
import { attempt, Button, Field, styles } from '../components/ui';
import { store } from '../data';
import { runSync } from '../lib/sync';
import { link, type Link } from '../services/connect';
import { readPhoto, removePhoto, writePhoto } from '../services/disk';

type Step =
  | { name: 'choose' | 'scan-first' | 'busy' }
  /** This device began: shows its code, then scans the answer. */
  | { name: 'show-first' | 'scan-answer'; code: string }
  /** This device scanned: shows its answer. */
  | { name: 'show-answer'; code: string }
  | { name: 'syncing'; sent: number; received: number }
  | { name: 'done'; sent: number; received: number }
  | { name: 'failed'; reason: string };

/** Copies changes between two devices directly. Both devices need this screen open. */
export default function Sync() {
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [typed, setTyped] = useState('');
  const current = useRef<Link | null>(null);
  const handling = useRef(false);
  const open = useRef(true);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      current.current?.close();
    };
  }, []);

  const fail = (l: Link | null) => (e: unknown) => {
    // Leaving or starting over also ends the connection, but is no failure.
    if (!open.current || current.current !== l) return;
    l?.close();
    current.current = null;
    setStep({ name: 'failed', reason: e instanceof Error ? e.message : String(e) });
  };

  const begin = async (otherCode?: string) => {
    setStep({ name: 'busy' });
    try {
      const l = await link(otherCode);
      if (!open.current) return l.close();
      current.current = l;
      setStep(otherCode === undefined ? { name: 'show-first', code: l.code } : { name: 'show-answer', code: l.code });
      l.connected
        .then(async (pipe) => {
          setStep({ name: 'syncing', sent: 0, received: 0 });
          const photos = { read: readPhoto, write: writePhoto, remove: removePhoto };
          const result = await runSync(store, pipe, photos, (sent, received) => {
            if (current.current === l) setStep({ name: 'syncing', sent, received });
          });
          if (current.current === l) {
            current.current = null;
            setStep({ name: 'done', ...result });
          }
          // Leaves time for the last message to reach the other device.
          setTimeout(l.close, 1500);
        })
        .catch(fail(l));
    } catch (e) {
      fail(null)(e);
    }
  };

  const takeCode = (code: string) => {
    if (handling.current) return;
    handling.current = true;
    void attempt('This code does not fit', async () => {
      if (step.name === 'scan-answer') {
        await current.current?.accept(code);
        setStep({ name: 'busy' });
      } else await begin(code);
      setTyped('');
    }).finally(() => {
      // The camera sees the same code many times a second.
      setTimeout(() => (handling.current = false), 1500);
    });
  };
  const restart = () => {
    const l = current.current;
    current.current = null;
    l?.close();
    setTyped('');
    setStep({ name: 'choose' });
  };

  const scanner = (
    <>
      <QrScanner onCode={takeCode} />
      <Field label="Or paste the code" value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} />
      <Button title="Use this code" disabled={!typed.trim()} onPress={() => takeCode(typed)} />
    </>
  );
  const shown = 'code' in step && step.name !== 'scan-answer' && (
    <>
      <QrCode text={step.code} />
      <Button title="Copy the code instead" icon="copy-outline" onPress={() => attempt('Could not copy', () => Clipboard.setStringAsync(step.code))} />
    </>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {step.name === 'choose' && (
        <>
          <Text style={styles.text}>
            Copies places, routes, hikes and photos directly from device to device, in both directions. No server is
            involved, and the connection is encrypted. If the same entry was changed on both, the newer version stays.
          </Text>
          <Text style={styles.text}>Connect both devices to the same Wi-Fi and open this screen on both.</Text>
          <Button title="Show a code on this device" icon="qr-code-outline" kind="primary" onPress={() => begin()} />
          <Button title="Scan the code of the other device" icon="scan-outline" onPress={() => setStep({ name: 'scan-first' })} />
        </>
      )}
      {step.name === 'show-first' && (
        <>
          <Text style={styles.heading}>1. Scan this with the other device</Text>
          {shown}
          <Button title="Next: scan the answer" kind="primary" onPress={() => setStep({ name: 'scan-answer', code: step.code })} />
        </>
      )}
      {step.name === 'scan-answer' && (
        <>
          <Text style={styles.heading}>2. Scan the code the other device shows now</Text>
          {scanner}
        </>
      )}
      {step.name === 'scan-first' && (
        <>
          <Text style={styles.heading}>1. Scan the code of the other device</Text>
          {scanner}
        </>
      )}
      {step.name === 'show-answer' && (
        <>
          <Text style={styles.heading}>2. Show this to the other device</Text>
          <Text style={styles.text}>Tap &quot;Next&quot; on the other device, then let it scan this code.</Text>
          {shown}
        </>
      )}
      {step.name === 'busy' && <Text style={styles.heading}>Connecting…</Text>}
      {step.name === 'syncing' && (
        <>
          <Text style={styles.heading}>Syncing…</Text>
          <Text style={styles.text}>{step.sent} sent, {step.received} received. Keep both screens open.</Text>
        </>
      )}
      {step.name === 'done' && (
        <>
          <Text style={styles.heading}>Both devices are up to date</Text>
          <Text style={styles.text}>{step.sent} sent, {step.received} received.</Text>
        </>
      )}
      {step.name === 'failed' && (
        <>
          <Text style={styles.heading}>Sync did not work</Text>
          <Text style={styles.text}>{step.reason}</Text>
        </>
      )}
      {step.name !== 'choose' && (
        <View style={styles.buttons}>
          <Button title={step.name === 'done' ? 'Sync again' : 'Start over'} onPress={restart} />
        </View>
      )}
    </ScrollView>
  );
}
