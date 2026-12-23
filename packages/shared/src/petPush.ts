/**
 * 寵物狀態推播（issue 200）：生理需求由照顧紀錄＋時間推算，沒人照顧時的走向是固定的，
 * 所以可以預先算出「何時生病、何時病倒」並預排本機推播（App 關著也會送）；有人照顧後重排就會取消。
 * 只在本機排程，不經中繼。純函式。
 */
import type { PlannedPush } from './notifications';
import { PET_FACE_LOW } from './petArt';
import { petVitals, PET_RESCUE_HOURS, PET_SICK_BELOW, type PetCare, type PetRhythm } from './petVitals';

const H = 3600000;
/** 只預排這麼久以內的 */
export const PET_PUSH_AHEAD_H = 72;
/** 每隻每種狀態 12 小時內只推一次 */
export const PET_PUSH_GAP_H = 12;
/** 病倒滿 18 小時（剩 6 小時）再提醒一次 */
export const PET_LAST_CALL_H = 18;

export type PetPushKind = 'sick' | 'down' | 'last';
/** 裝置設定：自己的寵物（生病、病倒）、家人的寵物（病倒）、自己的寵物缺需求（餓、髒、想睡、無聊；沒給＝不推） */
export interface PetPushPrefs { mine: boolean; family: boolean; need?: boolean }

/** 需求（與舞台表情同一個門檻 PET_FACE_LOW）：飢餓、清潔、精力、心情 */
export type PetNeed = 'hungry' | 'dirty' | 'sleepy' | 'bored';
export const PET_NEEDS: ReadonlyArray<[PetNeed, 'hunger' | 'clean' | 'energy' | 'fun', string]> = [
  ['hungry', 'hunger', '肚子餓了'], ['dirty', 'clean', '想洗澡了'], ['sleepy', 'energy', '想睡覺了'], ['bored', 'fun', '想找人玩了'],
];
export const DEFAULT_PET_PUSH: PetPushPrefs = { mine: true, family: true };

export interface PetPushPet { id: string; name: string; mine: boolean; adoptedAt: string | null; cares: readonly PetCare[]; favorite: string; rhythm?: PetRhythm }

/**
 * 沒人照顧時的走向：生病（健康＜40）與病倒的時間（毫秒）；已過世、還沒開始算時 null。
 * 生病時間從最後一次照顧往後找（不早於 72 小時前），同樣的資料算出來一樣，推播的 key 才穩定。
 */
export function petForecast(adoptedAt: string | null, cares: readonly PetCare[], nowMs: number, favorite: string, rhythm?: PetRhythm): { sickAt: number | null; downAt: number | null } | null {
  const iso = (ms: number) => new Date(ms).toISOString();
  const now = petVitals(adoptedAt, cares, iso(nowMs), favorite, rhythm);
  if (!now.started || now.phase === 'dead') return null;
  if (now.phase === 'down') return { sickAt: null, downAt: now.downAt ? Date.parse(now.downAt) : nowMs };
  const ahead = petVitals(adoptedAt, cares, iso(nowMs + PET_PUSH_AHEAD_H * H), favorite, rhythm);
  const downAt = ahead.downAt ? Date.parse(ahead.downAt) : null;
  const sickNow = (ms: number) => { const v = petVitals(adoptedAt, cares, iso(ms), favorite, rhythm); return v.phase !== 'ok' || v.health < PET_SICK_BELOW; };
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
 * 沒人照顧時，四項需求各自第一次低於 PET_FACE_LOW 的整點（毫秒）；生病以後交給生病推播，不再找。
 * 與 petForecast 一樣從最後一次照顧往後找（不早於 72 小時前），同樣的資料算出來一樣，key 才穩定。
 * 晚上自己睡覺精力會回復，所以「想睡」只會出現在白天。
 */
export function petNeedForecast(adoptedAt: string | null, cares: readonly PetCare[], nowMs: number, favorite: string, rhythm?: PetRhythm): Partial<Record<PetNeed, number>> | null {
  const iso = (ms: number) => new Date(ms).toISOString();
  const now = petVitals(adoptedAt, cares, iso(nowMs), favorite, rhythm);
  if (!now.started || now.phase === 'down' || now.phase === 'dead') return null;
  const lastCare = cares.reduce((m, c) => Math.max(m, Date.parse(c.at) || 0), adoptedAt ? Date.parse(adoptedAt) : 0);
  const start = Math.max(lastCare, nowMs - PET_PUSH_AHEAD_H * H), end = nowMs + PET_PUSH_AHEAD_H * H;
  const out: Partial<Record<PetNeed, number>> = {};
  for (let t = start + H; t <= end; t += H) {
    const v = petVitals(adoptedAt, cares, iso(t), favorite, rhythm);
    if (v.phase !== 'ok' || v.health < PET_SICK_BELOW) break;
    for (const [k, f] of PET_NEEDS) if (out[k] == null && v[f] < PET_FACE_LOW) out[k] = t;
    if (PET_NEEDS.every(([k]) => out[k] != null)) break;
  }
  return out;
}

/**
 * 推播計畫：自己的寵物生病、病倒、病倒滿 18 小時；家人的寵物病倒、病倒滿 18 小時。
 * sent＝已送出的推播 key → 時間；after＝勿擾時段往後延。推播只寫「○○需要照顧」。
 */
export function petPushes(pets: readonly PetPushPet[], prefs: PetPushPrefs, nowMs: number, sent: Readonly<Record<string, number>>, after: (ms: number) => number = (ms) => ms): PlannedPush[] {
  const out: PlannedPush[] = [];
  for (const p of pets) {
    if (!(p.mine ? prefs.mine : prefs.family)) continue;
    const f = petForecast(p.adoptedAt, p.cares, nowMs, p.favorite, p.rhythm);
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
    // 缺需求（只推自己的）：同一個時間點的合成一則（「小米肚子餓了，也想洗澡了」）
    if (!p.mine || !prefs.need) continue;
    const nf = petNeedForecast(p.adoptedAt, p.cares, nowMs, p.favorite, p.rhythm);
    if (!nf) continue;
    const due = new Map<number, Array<[string, string]>>();
    for (const [k, , label] of PET_NEEDS) {
      const at0: number | undefined = nf[k];
      if (at0 == null) continue;
      const key = `pet:${p.id}:need-${k}:${at0}`;
      if (sent[key] != null) continue;
      const at = after(Math.max(at0, nowMs));
      if (at > nowMs + PET_PUSH_AHEAD_H * H) continue;
      const prefix = `pet:${p.id}:need-${k}:`;
      if (Object.entries(sent).some(([sk, t]) => sk.startsWith(prefix) && Math.abs(t - at) < PET_PUSH_GAP_H * H)) continue;
      due.set(at, [...(due.get(at) ?? []), [key, label]]);
    }
    for (const [at, list] of [...due].sort((a, b) => a[0] - b[0])) {
      const body = `${p.name}${list[0][1]}` + (list.length > 1 ? `，也${list.slice(1).map((x) => x[1]).join('、')}` : '');
      out.push({ id: list[0][0], at, title: '電子寵物', body, keys: list.map((x) => x[0]), url: '/pet' });
    }
  }
  return out;
}
