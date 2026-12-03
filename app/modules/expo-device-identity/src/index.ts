import { requireOptionalNativeModule } from 'expo-modules-core';

/** 原生模組回傳的身分金鑰（公鑰與憑證鏈都是 base64url） */
export interface NativeIdentityKeys {
  sign: string;
  agree: string;
  signChain: string[];
  agreeChain: string[];
  strongBox: boolean;
}

export interface NativeIdentitySupport {
  supported: boolean;
  strongBox: boolean;
  reason: string | null;
}

interface Native {
  support(): NativeIdentitySupport;
  generate(alias: string, challenge: string): Promise<NativeIdentityKeys>;
  has(alias: string): boolean;
  sign(alias: string, data: string): Promise<string>;
  ecdh(alias: string, peer: string): Promise<string>;
  remove(alias: string): void;
}

/** 沒有原生模組（網頁、iPhone、Expo Go、舊版 APK）時為 null */
export const deviceIdentityNative = requireOptionalNativeModule<Native>('ExpoDeviceIdentity');
