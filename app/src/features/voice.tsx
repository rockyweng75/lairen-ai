import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { voiceNative } from '../../modules/expo-voice/src';
import { persist } from '../data/persist';
import { createVoiceController, type VoiceStatus } from '../data/voice';

/** 全 App 共用一個辨識器 */
export const voice = createVoiceController(voiceNative);

/** 喚醒聆聽開關（只存在這台裝置） */
export const WAKE_KEY = 'voice.wake';
const wakeListeners = new Set<(on: boolean) => void>();
let wakeCache: boolean | null = null;

export async function readWake(): Promise<boolean> {
  if (wakeCache == null) wakeCache = (await persist.read<boolean>(WAKE_KEY).catch(() => null)) ?? false;
  return wakeCache;
}
export async function writeWake(on: boolean) {
  wakeCache = on;
  wakeListeners.forEach((l) => l(on));
  await persist.write(WAKE_KEY, on);
}

/** 要麥克風權限；拒絕就回 false */
export async function ensureMic(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const p = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(p)) return true;
  const r = await PermissionsAndroid.request(p, { title: '允許使用麥克風', message: '喊「來人啊」或按麥克風鍵說話時才會收音；辨識在手機上進行。', buttonPositive: '允許', buttonNegative: '不允許' });
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

export function useVoiceStatus(): VoiceStatus {
  const [s, setS] = useState<VoiceStatus>(voice.status());
  useEffect(() => voice.subscribe(setS), []);
  return s;
}

export function useWakeSetting(): [boolean, (on: boolean) => Promise<boolean>] {
  const [on, setOn] = useState(wakeCache ?? false);
  useEffect(() => {
    void readWake().then(setOn);
    wakeListeners.add(setOn);
    return () => { wakeListeners.delete(setOn); };
  }, []);
  /** 打開時先要麥克風權限；拒絕就維持關閉並回 false */
  const set = async (next: boolean) => {
    if (next && !(await ensureMic())) return false;
    await writeWake(next);
    return true;
  };
  return [on, set];
}

/**
 * 掛在根版面：開啟喚醒聆聽時，App 在前景就聽「來人啊」。
 * 喊完直接接指令 → 開助手送出；只喊「來人啊」→ 開助手接續聆聽 5 秒。
 */
export function WakeListener() {
  const router = useRouter();
  const [on] = useWakeSetting();
  useEffect(() => {
    if (!on || !voice.available()) return;
    let cancelled = false;
    void ensureMic().then((ok) => {
      if (cancelled || !ok) return;
      voice.setForeground(AppState.currentState === 'active');
      voice.enableWake((command) => {
        router.push((command ? { pathname: '/assistant', params: { q: command, at: String(Date.now()) } } : { pathname: '/assistant', params: { voice: '1', at: String(Date.now()) } }) as never);
      });
    });
    const sub = AppState.addEventListener('change', (st) => voice.setForeground(st === 'active'));
    return () => { cancelled = true; sub.remove(); voice.disableWake(); };
  }, [on, router]);
  return null;
}
