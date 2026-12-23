import { requireOptionalNativeModule } from 'expo';

/** Own code for the iPhone, in `modules/background-session`. Null on Android, which has a service for this. */
const native = requireOptionalNativeModule<{ start(): Promise<void>; stop(): Promise<void> }>('BackgroundSession');

/** Has to be called while the app is open, or right after iOS started it again. Calling it twice does no harm. */
export const startSession = async () => native?.start();
export const stopSession = async () => native?.stop();
