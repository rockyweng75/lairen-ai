/**
 * 寵物提醒家事（issue 204）：快過期（3 天內，含已過期）的食材、該補貨的耗材，寵物用行為提醒。
 * 同一件事一天只提一次（看過或關掉就不再提）；挑選規則為純函式，資料由 App 端組好。
 */
export type PetNagKind = 'expiry' | 'restock';
export interface PetNag { key: string; kind: PetNagKind; itemId: string; name: string; days?: number }
export const PET_NAG_EXPIRY_DAYS = 3;

/** 先提快過期（越急越前面），再提該補貨；排除今天已提過的 */
export function petNagPick(list: readonly PetNag[], seen: readonly string[]): PetNag | null {
  const s = new Set(seen);
  const rank = (c: PetNag) => (c.kind === 'expiry' ? (c.days ?? 0) : 1000);
  return [...list].filter((c) => !s.has(c.key) && (c.kind !== 'expiry' || (c.days ?? 0) <= PET_NAG_EXPIRY_DAYS)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** 泡泡文字：只描述寵物的樣子與物品名稱 */
export function petNagText(c: PetNag): string {
  if (c.kind === 'restock') return `扒扒櫃子：${c.name}好像快沒了`;
  const d = c.days ?? 0;
  return `聞到怪味…${c.name}${d < 0 ? '已經過期了' : d === 0 ? '今天到期' : `再 ${d} 天到期`}`;
}

/** 每天的已提清單：換日就清空 */
export interface PetNagSeen { date: string; keys: string[] }
export const petNagSeenToday = (s: PetNagSeen | null | undefined, today: string): string[] => (s && s.date === today ? s.keys : []);
export const petNagMarkSeen = (s: PetNagSeen | null | undefined, today: string, key: string): PetNagSeen =>
  ({ date: today, keys: [...new Set([...petNagSeenToday(s, today), key])] });
