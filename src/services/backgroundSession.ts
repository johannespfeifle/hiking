import { requireOptionalNativeModule } from 'expo';
import type { Motion } from '../lib/rest';

/** Own code for the iPhone, in `modules/background-session`. Null on Android, which has a service for this. */
const native = requireOptionalNativeModule<{
  start(resting: boolean): Promise<void>;
  stop(): Promise<void>;
  isLocked?(): Promise<boolean>;
  takePressures?(): Promise<number[]>;
  addListener?(name: 'onMotion', listener: (event: { motion: Motion }) => void): unknown;
}>('BackgroundSession');

/** The first time, it has to be called while the app is open, or right after iOS started it again. During a rest, the barometer is off. */
export const startSession = async (resting: boolean) => native?.start(resting);
export const stopSession = async () => native?.stop();
/** What the motion sensor notices during a recording. Nothing without the permission "Motion & Fitness". */
export const onMotion = (listener: (motion: Motion) => void) => void native?.addListener?.('onMotion', (event) => listener(event.motion));
/** Null if the phone cannot tell. */
export const isLocked = async () => (await native?.isLocked?.()) ?? null;
/** The air pressure since the last call: time in milliseconds and kPa, one after the other. */
export const takePressures = async () => (await native?.takePressures?.()) ?? [];
