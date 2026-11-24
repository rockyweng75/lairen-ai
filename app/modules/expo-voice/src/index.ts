import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

export type VoiceEvent =
  | { type: 'start' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'error'; code: VoiceErrorCode; message: string }
  | { type: 'end' };
export type VoiceErrorCode = 'no-match' | 'silence' | 'audio' | 'client' | 'permission' | 'network' | 'busy' | 'server' | 'language' | 'unavailable' | 'offline' | 'unknown';
/** requireOffline：只用手機上的離線辨識（#57 喚醒聆聽），沒有就回報 offline 錯誤 */
export interface StartOptions { locale?: string; partial?: boolean; preferOffline?: boolean; requireOffline?: boolean; quiet?: boolean }

interface Native {
  isAvailable(): boolean;
  isOnDeviceAvailable?(): boolean;
  start(opts: StartOptions): void;
  stop(): void;
  cancel(): void;
  addListener(event: 'onVoice', cb: (e: VoiceEvent) => void): EventSubscription;
}

/** 沒有原生模組（網頁、iPhone、Expo Go）時為 null */
const native = requireOptionalNativeModule<Native>('ExpoVoice');

export const voiceNative = {
  present: native != null,
  isAvailable: (): boolean => { try { return native?.isAvailable() ?? false; } catch { return false; } },
  isOnDeviceAvailable: (): boolean => { try { return native?.isOnDeviceAvailable?.() ?? false; } catch { return false; } },
  start: (opts: StartOptions = {}) => native?.start(opts),
  stop: () => native?.stop(),
  cancel: () => native?.cancel(),
  addListener: (cb: (e: VoiceEvent) => void): { remove(): void } => native?.addListener('onVoice', cb) ?? { remove() {} },
};
