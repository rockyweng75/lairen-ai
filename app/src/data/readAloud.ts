import { READ_MIN_CHARS, READ_RATE, readableLength, readableText } from '@home/shared';
import { File } from 'expo-file-system';
import * as Speech from 'expo-speech';
import { Linking, Platform } from 'react-native';
import { recognizeText } from './deviceOcr';

/**
 * ＃291 念給我聽：照片用手機上的文字辨識（ML Kit），整理後用手機內建語音念出來。
 * 照片與辨識出的文字不送線上模型、不存檔、不同步、不進診斷日誌；照片辨識完就刪除。
 * 文字辨識只有 Android 有（網頁、iPhone 回覆不支援）。
 */
export const readAloudSupported = (): boolean => Platform.OS === 'android';

export type ReadResult = { ok: true; paras: string[] } | { ok: false; reason: 'unsupported' | 'unclear' };

/** 刪掉拍照或選照片留下的暫存檔（失敗不影響流程） */
export async function deleteTemp(uri: string | null | undefined): Promise<void> {
  if (!uri || Platform.OS === 'web') return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch { /* 已經不在 */ }
}

/** 辨識照片的文字並整理成段落；`keep` 為 true 時不刪照片（放大鏡停住的畫面由畫面自己刪） */
export async function readPhoto(uri: string, opts: { keep?: boolean } = {}): Promise<ReadResult> {
  if (!readAloudSupported()) return { ok: false, reason: 'unsupported' };
  try {
    const raw = await recognizeText(uri);
    const paras = readableText(raw ? [raw] : []);
    if (readableLength(paras.join('')) < READ_MIN_CHARS) return { ok: false, reason: 'unclear' };
    return { ok: true, paras };
  } finally {
    if (!opts.keep) await deleteTemp(uri);
  }
}

/** 手機有沒有中文語音：true 有、false 沒有、null 讀不到語音清單（不提示） */
export async function hasChineseVoice(): Promise<boolean | null> {
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    if (!voices.length) return null;
    return voices.some((v) => /^(zh|cmn|yue)/i.test(v.language));
  } catch {
    return null;
  }
}

/** 長文切成語音引擎念得了的段（Android 上限約 4000 字） */
export function speechChunks(paras: string[], max = Speech.maxSpeechInputLength || 4000): string[] {
  const out: string[] = [];
  let cur = '';
  for (const p of paras) {
    for (let i = 0; i < p.length; i += max) {
      const part = p.slice(i, i + max);
      if (cur && cur.length + part.length + 1 > max) { out.push(cur); cur = ''; }
      cur = cur ? `${cur}\n${part}` : part;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** 念出來（先停掉正在念的）；slow：念慢一點 */
export function speakParas(paras: string[], slow = false, onDone?: () => void): void {
  try { void Speech.stop(); } catch { /* 沒有語音引擎 */ }
  const chunks = speechChunks(paras);
  chunks.forEach((text, i) => {
    try {
      Speech.speak(text, { language: 'zh-TW', rate: slow ? READ_RATE.slow : READ_RATE.normal, onDone: i === chunks.length - 1 ? onDone : undefined, onStopped: i === chunks.length - 1 ? onDone : undefined, onError: onDone });
    } catch { onDone?.(); }
  });
}

export function stopSpeaking(): void {
  try { void Speech.stop(); } catch { /* 沒有語音引擎 */ }
}

/** 開系統「文字轉語音」設定（下載中文語音）；開不了就開 App 設定 */
export async function openTtsSettings(): Promise<void> {
  try {
    await Linking.sendIntent('com.android.settings.TTS_SETTINGS');
  } catch {
    await Linking.openSettings().catch(() => undefined);
  }
}
