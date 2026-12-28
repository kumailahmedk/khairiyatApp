import { requireOptionalNativeModule } from 'expo';

export type NativeAlarm = { id: string; peak: number; until: number };
type Native = {
  configure(
    level: number,
    always: boolean,
    trip: boolean,
    name: string,
    contacts: string[],
    lang: string,
    smsLang: string,
  ): boolean;
  answer(): void;
  fireNow(): void;
  serverKnows(id: string): void;
  current(): NativeAlarm | null;
  status(): { running: boolean; rides: boolean; battery: boolean };
  askBattery(): void;
  setAppIsOpen(open: boolean, lang: string): void;
  stopRinging(kind: 'call' | 'alarm'): void;
  callIsRinging(): boolean;
  sirenIsOn(): boolean;
  leaveLockScreen(): void;
  canFillScreen(): boolean;
  openFillScreen(): void;
  hasAutostart(): boolean;
  openAutostart(): void;
  placeName(lat: number, lng: number, lang: string): Promise<string | null>;
};
/** null on iOS and in Expo Go. */
export default requireOptionalNativeModule<Native>('CrashDetector');

/** SMS from the phone's own SIM. null on iOS and in Expo Go. */
export const simSms = requireOptionalNativeModule<{
  ready(): boolean;
  hasSim(): boolean;
  send(phone: string, text: string): Promise<boolean>;
  pickContact(): Promise<{ name: string; phone: string } | null>;
}>('EmergencySms');
