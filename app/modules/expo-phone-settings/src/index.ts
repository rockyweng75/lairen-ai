import { requireOptionalNativeModule } from 'expo-modules-core';
import type { PhonePanel, PhoneState } from '@home/shared';

interface Native {
  getState(): Promise<PhoneState>;
  setVolume(ring: number, media: number, ringerMode: string | null): Promise<boolean>;
  setDnd(on: boolean): Promise<boolean>;
  setBrightness(value: number, auto: boolean): Promise<boolean>;
  setAutoRotate(on: boolean): Promise<boolean>;
  setTorch(on: boolean): Promise<boolean>;
  showInputPicker(): Promise<boolean>;
  openPanel(kind: PhonePanel): boolean;
}

/** #289：沒有原生模組（網頁、iPhone、Expo Go、舊版 APK）時為 null */
export const phoneSettingsNative = requireOptionalNativeModule<Native>('ExpoPhoneSettings');
