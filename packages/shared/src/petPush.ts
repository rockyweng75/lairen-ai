/**
 * 寵物狀態推播（issue 200）：生理需求由照顧紀錄＋時間推算，沒人照顧時的走向是固定的，
 * 所以可以預先算出「何時生病、何時病倒」並預排本機推播（App 關著也會送）；有人照顧後重排就會取消。
 * 只在本機排程，不經中繼。純函式。
 */
import type { PlannedPush } from './notifications';
import { petVitals, PET_RESCUE_HOURS, PET_SICK_BELOW, type PetCare } from './petVitals';

const H = 3600000;
/** 只預排這麼久以內的 */
export const PET_PUSH_AHEAD_H = 72;
/** 每隻每種狀態 12 小時內只推一次 */
export const PET_PUSH_GAP_H = 12;
/** 病倒滿 18 小時（剩 6 小時）再提醒一次 */
export const PET_LAST_CALL_H = 18;

export type PetPushKind = 'sick' | 'down' | 'last';
/** 裝置設定：自己的寵物（生病、病倒）、家人的寵物（病倒） */
export interface PetPushPrefs { mine: boolean; family: boolean }
export const DEFAULT_PET_PUSH: PetPushPrefs = { mine: true, family: true };

export interface PetPushPet { id: string; name: string; mine: boolean; adoptedAt: string | null; cares: readonly PetCare[]; favorite: string }

/**
 * 沒人照顧時的走向：生病（健康＜40）與病倒的時間（毫秒）；已過世、還沒開始算時 null。
 * 生病時間從最後一次照顧往後找（不早於 72 小時前），同樣的資料算出來一樣，推播的 key 才穩定。
 */
export function petForecast(adoptedAt: string | null, cares: readonly PetCare[], nowMs: number, favorite: string): { sickAt: number | null; downAt: number | null } | null {
  const iso = (ms: number) => new Date(ms).toISOString();
  const now = petVitals(adoptedAt, cares, iso(nowMs), favorite);
  if (!now.started || now.phase === 'dead') return null;
  if (now.phase === 'down') return { sickAt: null, downAt: now.downAt ? Date.parse(now.downAt) : nowMs };
  const ahead = petVitals(adoptedAt, cares, iso(nowMs + PET_PUSH_AHEAD_H * H), favorite);
  const downAt = ahead.downAt ? Date.parse(ahead.downAt) : null;
  const sickNow = (ms: number) => { const v = petVitals(adoptedAt, cares, iso(ms), favorite); return v.phase !== 'ok' || v.health < PET_SICK_BELOW; };
  const lastCare = cares.reduce((m, c) => Math.max(m, Date.parse(c.at) || 0), adoptedAt ? Date.parse(adoptedAt) : 0);
  const start = Math.max(lastCare, nowMs - PET_PUSH_AHEAD_H * H);
  const end = downAt ?? nowMs + PET_PUSH_AHEAD_H * H;
  // 先每 3 小時找，再往回逐小時找第一個生病的整點
  let sickAt: number | null = null;
  for (let t = start + H; t <= end; t += 3 * H) {
    if (!sickNow(t)) continue;
    let s = t;
    for (let k = 1; k <= 2 && s - H > start && sickNow(s - H); k++) s -= H;
    sickAt = s;
    break;
  }
  if (sickAt == null && downAt != null) sickAt = downAt;
  return { sickAt, downAt };
}

/**
 * 推播計畫：自己的寵物生病、病倒、病倒滿 18 小時；家人的寵物病倒、病倒滿 18 小時。
 * sent＝已送出的推播 key → 時間；after＝勿擾時段往後延。推播只寫「○○需要照顧」。
 */
export function petPushes(pets: readonly PetPushPet[], prefs: PetPushPrefs, nowMs: number, sent: Readonly<Record<string, number>>, after: (ms: number) => number = (ms) => ms): PlannedPush[] {
  const out: PlannedPush[] = [];
  for (const p of pets) {
    if (!(p.mine ? prefs.mine : prefs.family)) continue;
    const f = petForecast(p.adoptedAt, p.cares, nowMs, p.favorite);
    if (!f) continue;
    const ev: Array<[PetPushKind, number]> = [];
    if (p.mine && f.sickAt != null && (f.downAt == null || f.downAt > nowMs) && f.sickAt !== f.downAt) ev.push(['sick', f.sickAt]);
    if (f.downAt != null) {
      if (f.downAt + PET_LAST_CALL_H * H > nowMs) ev.push(['down', f.downAt]);
      if (f.downAt + PET_RESCUE_HOURS * H > nowMs) ev.push(['last', f.downAt + PET_LAST_CALL_H * H]);
    }
    for (const [kind, at0] of ev) {
      const key = `pet:${p.id}:${kind}:${at0}`;
      if (sent[key] != null) continue;
      const at = after(Math.max(at0, nowMs));
      if (at > nowMs + PET_PUSH_AHEAD_H * H) continue;
      const prefix = `pet:${p.id}:${kind}:`;
      if (Object.entries(sent).some(([k, t]) => k.startsWith(prefix) && Math.abs(t - at) < PET_PUSH_GAP_H * H)) continue;
      out.push({ id: key, at, title: '電子寵物', body: `${p.name}需要照顧`, keys: [key], url: p.mine ? '/pet' : `/pet?id=${p.id}` });
    }
  }
  return out;
}
