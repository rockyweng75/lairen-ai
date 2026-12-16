import { persist } from '../../data/persist';

/** 寵物的裝置設定（不同步）：音效、手的膚色、看過手指操作示範；看過的等級（升級慶祝只播一次） */
export interface PetPrefs { sound: boolean; skin: number; demo?: boolean }
const PREFS = 'pet.prefs';
const LOCAL = 'pet.local';
export const DEFAULT_PET_PREFS: PetPrefs = { sound: true, skin: 0 };

export async function loadPetPrefs(): Promise<PetPrefs> {
  const p = await persist.read<Partial<PetPrefs>>(PREFS).catch(() => null);
  return { ...DEFAULT_PET_PREFS, ...(p ?? {}) };
}
export const savePetPrefs = (p: PetPrefs) => persist.write(PREFS, p).catch(() => {});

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
