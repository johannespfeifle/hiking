import * as Clipboard from 'expo-clipboard';
import { getRandomBytes } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { QrCode } from '../components/QrCode';
import { QrScanner } from '../components/QrScanner';
import { Page } from '../components/Page';
import { Text } from '../components/Text';
import { attempt, Button, Field, styles } from '../components/ui';
import { store } from '../data';
import { runSync } from '../lib/sync';
import { joinCode, makeWord, readCode, showWord, WORD } from '../lib/syncCode';
import { link, type Link } from '../services/connect';
import { readPhoto, removePhoto, writePhoto } from '../services/disk';
import { openMailbox, type Mailbox } from '../services/relay';

type Step =
  | { name: 'choose' | 'enter' | 'busy' }
  /** This device began: shows its code and waits for the answer. `word` is what the code starts with, and enough if the rest was sent. */
  | { name: 'show'; code: string; word: string; sent: boolean }
  /** Without internet, the answer comes as a second code. */
  | { name: 'scan-answer' }
  /** This device has the code of the other one. `answer` is shown if the internet cannot bring it there. */
  | { name: 'joining'; answer: string; late: boolean }
  | { name: 'syncing'; sent: number; received: number }
  | { name: 'done'; sent: number; received: number }
  | { name: 'failed'; reason: string };

/** How long the code of a device is good for. */
const PATIENCE = 10 * 60_000;
const isOffer = (text: string) => text.startsWith('HIKE1 o ');
const isAnswer = (text: string) => text.startsWith('HIKE1 a ');

/** Copies changes between two devices directly. Both devices need this screen open. */
export default function Sync() {
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [typed, setTyped] = useState('');
  const current = useRef<Link | null>(null);
  const mailbox = useRef<Mailbox | null>(null);
  const handling = useRef(false);
  const open = useRef(true);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      current.current?.close();
      mailbox.current?.close();
    };
  }, []);

  /** Ends everything that is under way. */
  const drop = () => {
    const l = current.current;
    current.current = null;
    mailbox.current?.close();
    mailbox.current = null;
    l?.close();
  };
  const fail = (l: Link | null) => (e: unknown) => {
    // Leaving or starting over also ends the connection, but is no failure.
    if (!open.current || current.current !== l) return;
    drop();
    setStep({ name: 'failed', reason: e instanceof Error ? e.message : String(e) });
  };

  const syncWhenConnected = (l: Link) => {
    current.current = l;
    l.connected
      .then(async (pipe) => {
        mailbox.current?.close();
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
  };

  const begin = async () => {
    setStep({ name: 'busy' });
    try {
      const l = await link();
      if (!open.current) return l.close();
      syncWhenConnected(l);
      const word = makeWord(getRandomBytes(WORD));
      setStep({ name: 'show', code: joinCode(word, l.code), word, sent: false });
      // Without internet this fails, and the answer has to be scanned.
      void (async () => {
        const box = await openMailbox(word);
        if (current.current !== l) return;
        mailbox.current = box;
        // A browser cannot send, but listen.
        box.post(l.code).then(
          () => setStep((s) => (s.name === 'show' && s.word === word ? { ...s, sent: true } : s)),
          (e) => console.warn('The code has to be scanned:', e),
        );
        const answer = await box.next(isAnswer, PATIENCE);
        if (current.current !== l) return;
        setStep({ name: 'busy' });
        await l.accept(answer);
      })().catch((e) => console.warn('No answer over the internet:', e));
    } catch (e) {
      fail(null)(e);
    }
  };

  const join = async (text: string) => {
    const { word, offer } = readCode(text);
    setStep({ name: 'busy' });
    try {
      const box = await openMailbox(word);
      if (!open.current) return;
      mailbox.current = box;
      const first = offer ?? (await box.next(isOffer, 15_000).catch(() => {
        throw new Error('No device shows this code right now. Check the code and the internet connection of both devices.');
      }));
      const l = await link(first);
      if (!open.current) return l.close();
      syncWhenConnected(l);
      const wait = (late: boolean) => setStep((s) => (current.current === l && (!late || s.name === 'joining') ? { name: 'joining', answer: l.code, late } : s));
      wait(false);
      // The other device may have no internet, even if this one has.
      const timer = setTimeout(() => wait(true), 8000);
      await box.post(l.code).catch(() => {
        clearTimeout(timer);
        wait(true);
      });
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
      } else await join(code);
      setTyped('');
    }).finally(() => {
      // The camera sees the same code many times a second.
      setTimeout(() => (handling.current = false), 1500);
    });
  };
  const copy = (code: string) => attempt('Could not copy', () => Clipboard.setStringAsync(code));
  const restart = () => {
    drop();
    setTyped('');
    setStep({ name: 'choose' });
  };

  return (
    <Page>
      {step.name === 'choose' && (
        <>
          <Text style={styles.text}>
            Copies places, routes, hikes and photos directly from device to device, in both directions. If the same entry was changed on both, the
            newer version stays.
          </Text>
          <Text style={styles.text}>
            Connect both devices to the same Wi-Fi and open this screen on both. One shows a code, the other scans it. If one of them is a browser, show the
            code there and scan it with the phone.
          </Text>
          <View style={styles.buttons}>
            <Button title="Show a code" kind="primary" onPress={() => begin()} />
            <Button title="Scan or type a code" onPress={() => setStep({ name: 'enter' })} />
          </View>
          <Text style={styles.small}>
            The devices find each other through ntfy.sh, a free service that passes on their network addresses, encrypted. Everything else goes directly from
            device to device, encrypted too. It takes a second code, back from the other device, without internet or if a browser does the scanning.
          </Text>
        </>
      )}
      {step.name === 'show' && (
        <>
          <Text style={styles.heading}>Scan this with the other device</Text>
          <QrCode text={step.code} />
          {step.sent && (
            <>
              <Text style={styles.text}>Or type this there:</Text>
              <Text style={[styles.heading, { textAlign: 'center' }]} selectable accessibilityLabel={[...step.word].join(' ')}>{showWord(step.word)}</Text>
            </>
          )}
          <Text style={styles.small}>Then it starts by itself. If the other device shows a code as well, scan that one here.</Text>
          <View style={styles.buttons}>
            <Button title="Scan its code" onPress={() => setStep({ name: 'scan-answer' })} />
            <Button title="Copy the code" onPress={() => copy(step.code)} />
          </View>
        </>
      )}
      {step.name === 'scan-answer' && (
        <>
          <Text style={styles.heading}>Scan the code the other device shows</Text>
          <QrScanner onCode={takeCode} />
          <Field label="Or paste it" value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} />
          <View style={styles.buttons}>
            <Button title="Connect" kind="primary" disabled={!typed.trim()} onPress={() => takeCode(typed.trim())} />
          </View>
        </>
      )}
      {step.name === 'enter' && (
        <>
          <Text style={styles.heading}>Scan the code of the other device</Text>
          <QrScanner onCode={takeCode} />
          <Field
            label="Or type it"
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            autoCorrect={false}
            onSubmitEditing={() => typed.trim() && takeCode(typed)}
          />
          <View style={styles.buttons}>
            <Button title="Connect" kind="primary" disabled={!typed.trim()} onPress={() => takeCode(typed)} />
          </View>
        </>
      )}
      {step.name === 'joining' && (
        <>
          <Text style={styles.heading}>{step.late ? 'Show this to the other device' : 'Connecting…'}</Text>
          {step.late && (
            <>
              <Text style={styles.text}>It still needs the code of this one. Tap &quot;Scan its code&quot; there.</Text>
              <QrCode text={step.answer} />
              <View style={styles.buttons}>
                <Button title="Copy the code" onPress={() => copy(step.answer)} />
              </View>
            </>
          )}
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
    </Page>
  );
}
