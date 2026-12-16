import type { PetCareKind } from './petVitals';

/**
 * 小遊戲（issue 208）：躲貓貓（3 次內找到）、接零食（30 秒）。
 * 玩完算一次「玩」的照顧（沿用照顧的效果遞減），不給經驗值；中途結束不算。
 */
export type PetGame = 'seek' | 'catch';
export const PET_GAMES: ReadonlyArray<readonly [PetGame, string]> = [['seek', '躲貓貓'], ['catch', '接零食']];
export const PET_SEEK_TRIES = 3;
export const PET_CATCH_SECONDS = 30;
export interface PetGameResult { found?: boolean; tries?: number; score?: number; cancel?: boolean }

/** 玩完記哪一種照顧；中途結束不記 */
export const petGameCare = (r: PetGameResult): PetCareKind | null => (r.cancel ? null : 'ball');

/** 接零食最高分（只存在裝置）；回傳新的最高分與是否破紀錄 */
export function petGameBest(best: number | undefined, r: PetGameResult): { best: number; record: boolean } {
  const s = r.score ?? 0, b = best ?? 0;
  return r.cancel || s <= b ? { best: b, record: false } : { best: s, record: true };
}
