import type { PetNagSeen } from '@home/shared';
import { persist } from '../../../data/persist';

/** 寵物的裝置設定（不同步）：音效、手的膚色、看過手指操作示範；看過的等級（升級慶祝只播一次） */
/** pushMine／pushFamily（issue 200）：自己的寵物生病病倒、家人的寵物病倒時推播；pushNeed：自己的寵物餓、髒、想睡、無聊時推播（沒設定＝開） */
/** bgWalk（issue 284）：背景散步（沒設定＝關） */
export interface PetPrefs { sound: boolean; skin: number; demo?: boolean; pushMine?: boolean; pushFamily?: boolean; pushNeed?: boolean; festivalOff?: boolean; catchBest?: number; bgWalk?: boolean }
const PREFS = 'pet.prefs';
const LOCAL = 'pet.local';
export const DEFAULT_PET_PREFS: PetPrefs = { sound: true, skin: 0 };

export async function loadPetPrefs(): Promise<PetPrefs> {
  const p = await persist.read<Partial<PetPrefs>>(PREFS).catch(() => null);
  return { ...DEFAULT_PET_PREFS, ...(p ?? {}) };
}
const prefListeners = new Set<() => void>();
/** 設定改變（推播開關）時通知推播排程重排 */
export const onPetPrefs = (cb: () => void) => { prefListeners.add(cb); return () => { prefListeners.delete(cb); }; };
export const savePetPrefs = (p: PetPrefs) => persist.write(PREFS, p).catch(() => {}).then(() => prefListeners.forEach((cb) => cb()));

/** 上次在這台裝置看到的等級；回傳 null＝第一次看到 */
export async function seenPetLevel(petId: string): Promise<number | null> {
  const m = await persist.read<Record<string, number>>(LOCAL).catch(() => null);
  return m?.[petId] ?? null;
}
export async function markPetLevel(petId: string, level: number) {
  const m = (await persist.read<Record<string, number>>(LOCAL).catch(() => null)) ?? {};
  await persist.write(LOCAL, { ...m, [petId]: level }).catch(() => {});
}

/** issue 198 紀念日慶祝：每台裝置每隻寵物每個紀念日只播一次（記最後播過的日期） */
const MILESTONE = 'pet.milestone';
export async function takePetMilestone(petId: string, date: string): Promise<boolean> {
  const m = (await persist.read<Record<string, string>>(MILESTONE).catch(() => null)) ?? {};
  if (m[petId] === date) return false;
  await persist.write(MILESTONE, { ...m, [petId]: date }).catch(() => {});
  return true;
}

/** issue 204 寵物提醒家事：今天已提過的（只存在裝置） */
const NAG = 'pet.nag';
export const loadPetNagSeen = async (): Promise<PetNagSeen | null> => (await persist.read<PetNagSeen>(NAG).catch(() => null)) ?? null;
export const savePetNagSeen = (s: PetNagSeen) => persist.write(NAG, s).catch(() => {});

/** issue 206 早上第一次打開（每台裝置每天一次） */
export async function takePetMorning(date: string): Promise<boolean> {
  const k = 'pet.morning';
  if ((await persist.read<string>(k).catch(() => null)) === date) return false;
  await persist.write(k, date).catch(() => {});
  return true;
}
