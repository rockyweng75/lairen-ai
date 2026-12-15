import { checkPin, makePinRecord, normalizePinRecord, type PinCheck, type PinRecord } from '@home/shared';
import { bytesToHex } from '@noble/ciphers/utils.js';
import * as Crypto from 'expo-crypto';
import { readSecret, writeSecret } from './secrets';

/**
 * App 內 PIN（#94）：雜湊＋鹽與錯誤冷卻存在加密區 `lock.pin`（只在這台裝置，不同步、不寫變更紀錄、不進日誌）。
 * 比對與冷卻規則在 @home/shared pinLock。
 */
export const PIN_KEY = 'lock.pin';

export const readPin = async (): Promise<PinRecord | null> => normalizePinRecord(await readSecret<unknown>(PIN_KEY).catch(() => null));
export const hasPin = async () => (await readPin()) !== null;

export async function setPin(pin: string): Promise<void> {
  const rec = await makePinRecord(pin, bytesToHex(Crypto.getRandomBytes(16)));
  await writeSecret(PIN_KEY, rec);
}

export const clearPin = () => writeSecret(PIN_KEY, null);

/** 比對 PIN 並把錯誤次數寫回（冷卻跨重開 App 仍有效） */
export async function verifyPin(pin: string, now = Date.now()): Promise<PinCheck | null> {
  const rec = await readPin();
  if (!rec) return null;
  const r = await checkPin(rec, pin, now);
  if (JSON.stringify(r.record) !== JSON.stringify(rec)) await writeSecret(PIN_KEY, r.record);
  return r;
}
