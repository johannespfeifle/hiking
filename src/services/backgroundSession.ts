import { requireOptionalNativeModule } from 'expo';

/** Own code for the iPhone, in `modules/background-session`. Null on Android, which has a service for this. */
const native = requireOptionalNativeModule<{
  start(): Promise<void>;
  stop(): Promise<void>;
  isLocked?(): Promise<boolean>;
  takePressures?(): Promise<number[]>;
}>('BackgroundSession');

/** Has to be called while the app is open, or right after iOS started it again. Calling it twice does no harm. */
export const startSession = async () => native?.start();
export const stopSession = async () => native?.stop();
/** Null if the phone cannot tell. */
export const isLocked = async () => (await native?.isLocked?.()) ?? null;
/** The air pressure since the last call: time in milliseconds and kPa, one after the other. */
export const takePressures = async () => (await native?.takePressures?.()) ?? [];
