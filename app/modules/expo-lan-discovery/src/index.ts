import { requireOptionalNativeModule } from 'expo-modules-core';
import type { DiscoveredService } from '@home/shared';

interface Native {
  discover(type: string, timeoutMs: number): Promise<DiscoveredService[]>;
}

/** 沒有原生模組（網頁、iPhone、Expo Go、舊版 APK）時為 null */
export const lanDiscoveryNative = requireOptionalNativeModule<Native>('ExpoLanDiscovery');
