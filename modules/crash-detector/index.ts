import { requireOptionalNativeModule, type EventSubscription } from 'expo';

type Native = {
  start(level: number): boolean;
  stop(): void;
  answered(): void;
  addListener(name: 'onImpact', cb: (e: { peak: number }) => void): EventSubscription;
  addListener(name: 'onNoAnswer', cb: () => void): EventSubscription;
};
/** null on iOS and in Expo Go. */
export default requireOptionalNativeModule<Native>('CrashDetector');

/** SMS from the phone's own SIM. null on iOS and in Expo Go. */
export const simSms = requireOptionalNativeModule<{ ready(): boolean; send(phone: string, text: string): Promise<boolean> }>('EmergencySms');
