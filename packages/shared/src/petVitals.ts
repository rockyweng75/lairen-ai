import type { PetParts } from './pet';
import { PET_FACE_LOW, type PetFace } from './petArt';
import { petPersona } from './petPersona';

/**
 * 寵物的生理需求（issue 147）：飢餓、清潔、精力、心情隨時間下降，靠照顧補充；健康由需求決定，歸零先病倒、24 小時沒救回就死亡。
 * 狀態不存，一律由「照顧紀錄」（petCare，只新增）＋時間推算，所有裝置算出來一樣、不會有同步衝突。
 * 全家狀態並存：照顧當下記下全家狀態快照（fam），庫存不足時餵食效果減半、待辦或計劃落後時清潔與心情掉得比較快。
 */
export type PetCareKind = 'feed' | 'bath' | 'sleep' | 'ball' | 'pat' | 'tickle' | 'five';
export const PET_CARE_KINDS: readonly PetCareKind[] = ['feed', 'bath', 'sleep', 'ball', 'pat', 'tickle', 'five'];
export interface PetFam { full: number | null; mood: number | null; clean: number | null }
export interface PetCare { at: string; kind: PetCareKind; food?: string; fam?: PetFam | null }
/** good 有效、weak 效果小、none 沒效果（不需要或做不到）、overdo 過量（有反效果） */
export type PetCareEffect = 'good' | 'weak' | 'none' | 'overdo';
export type PetPhase = 'ok' | 'sick' | 'down' | 'dead';

export interface PetVitals {
  hunger: number; clean: number; energy: number; fun: number; health: number;
  phase: PetPhase;
  /** 病倒的時間（phase down／dead） */
  downAt: string | null;
  diedAt: string | null;
  /** 時鐘是否已開始（舊寵物在第一次照顧前不會變化） */
  started: boolean;
}

export const PET_START: Pick<PetVitals, 'hunger' | 'clean' | 'energy' | 'fun' | 'health'> = { hunger: 80, clean: 80, energy: 80, fun: 80, health: 100 };
export const PET_RESCUE_HOURS = 24;
/** 健康低於這個值算生病（行為看得出來） */
export const PET_SICK_BELOW = 40;
/** 每隻寵物每天最多記幾筆照顧（超過只播動畫、不記） */
export const PET_CARE_DAILY_CAP = 80;

const H = 3600000;

/**
 * 每隻的生活節奏（由寵物 id 推算、不存，所有裝置一致）：一天吃幾餐、洗幾次澡、多久沒人理會覺得無聊（醒著的小時數）。
 * 個性讓範圍偏一邊：貪吃吃得多、好動容易髒、黏人很快就想找人、獨立可以自己待比較久。
 */
export interface PetRhythm { meals: number; baths: number; lonelyH: number }
/** 新節奏從這個時間起生效（之前的照顧照舊規則推算，現有寵物的狀態不會因改版突然變差） */
export const PET_RHYTHM_FROM = Date.parse('2026-12-23T16:00:00Z');
export function petRhythm(petId: string): PetRhythm {
  let h = 2166136261;
  for (const ch of `rhythm:${petId}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const u = (k: number) => { const x = Math.imul(h ^ (h >>> 15) ^ k, 2654435761) >>> 0; return (x % 1000) / 999; };
  const p = petPersona(petId);
  const range = (lo: number, hi: number, v: number) => Math.round((lo + (hi - lo) * v) * 10) / 10;
  return {
    meals: p === 'greedy' ? range(2.5, 2.8, u(1)) : range(1.9, 2.7, u(1)),
    baths: p === 'active' ? range(1.1, 1.5, u(2)) : range(0.6, 1.3, u(2)),
    lonelyH: p === 'clingy' ? range(3, 4.5, u(3)) : p === 'independent' ? range(7, 9, u(3)) : range(4, 7, u(3)),
  };
}
/**
 * 節奏換成每小時的下降量：一餐約補 35（一般 +30、最愛 +40），一天下降＝白天 15 小時＋晚上 9 小時減半＝19.5 倍白天速度；
 * 洗一次補 50，晚上掉白天的 1/3，一天＝18 倍白天速度。
 */
const rhythmRates = (r: PetRhythm) => ({ hunger: (r.meals * 35) / 19.5, clean: (r.baths * 50) / 18 });

const clamp = (v: number) => Math.max(0, Math.min(100, v));
const taipeiHour = (ms: number) => new Date(ms + 8 * H).getUTCHours();
const isNight = (ms: number) => { const h = taipeiHour(ms); return h >= 22 || h < 7; };

/** awake＝上次有人理牠之後醒著的小時數（新節奏的無聊用） */
type State = { hunger: number; clean: number; energy: number; fun: number; health: number; awake: number };

/** 每小時的變化：白天醒著、晚上 22–7 點自己睡（精力回復、餓得慢） */
function decay(st: State, hours: number, atMs: number, fam: PetFam | null | undefined, rh: PetRhythm | undefined) {
  const slowClean = fam?.clean != null && fam.clean < 50 ? 1.5 : 1;
  const slowFun = fam?.mood != null && fam.mood < 50 ? 1.5 : 1;
  if (rh && atMs >= PET_RHYTHM_FROM) {
    // 新節奏：飢餓、清潔依每隻的餐數與洗澡次數；心情改成「多久沒人理」——醒著滿 lonelyH 小時就無聊（低於表情門檻），之後繼續慢慢掉
    const k = rhythmRates(rh);
    if (isNight(atMs)) {
      st.hunger = clamp(st.hunger - (k.hunger / 2) * hours);
      st.clean = clamp(st.clean - (k.clean / 3) * hours * slowClean);
      st.energy = clamp(st.energy + 5 * hours);
    } else {
      st.hunger = clamp(st.hunger - k.hunger * hours);
      st.clean = clamp(st.clean - k.clean * hours * slowClean);
      st.energy = clamp(st.energy - 2.5 * hours);
      st.awake += hours;
      st.fun = st.awake >= rh.lonelyH ? clamp(Math.min(st.fun, PET_FACE_LOW - 1) - 2 * hours * slowFun) : clamp(st.fun - 0.5 * hours);
    }
  } else if (isNight(atMs)) {
    st.hunger = clamp(st.hunger - 1.5 * hours);
    st.clean = clamp(st.clean - 0.5 * hours * slowClean);
    st.energy = clamp(st.energy + 5 * hours);
  } else {
    st.hunger = clamp(st.hunger - 3 * hours);
    st.clean = clamp(st.clean - 1.5 * hours * slowClean);
    st.energy = clamp(st.energy - 2.5 * hours);
    st.fun = clamp(st.fun - 2 * hours * slowFun);
  }
  const low = [st.hunger, st.clean, st.energy, st.fun].filter((v) => v < 20).length;
  if (low) st.health = clamp(st.health - 2 * low * hours);
  else if ([st.hunger, st.clean, st.energy, st.fun].every((v) => v >= 50)) st.health = clamp(st.health + 1 * hours);
}

const within = (cares: readonly PetCare[], i: number, kinds: readonly PetCareKind[], ms: number) => {
  const t = Date.parse(cares[i].at);
  let n = 0;
  for (let j = i - 1; j >= 0; j--) {
    const tj = Date.parse(cares[j].at);
    if (t - tj > ms) break;
    if (kinds.includes(cares[j].kind)) n++;
  }
  return n;
};

/** 一筆照顧的效果（依當下狀態與最近的照顧）；會直接改 st */
function apply(st: State, cares: readonly PetCare[], i: number, favorite: string): PetCareEffect {
  const c = cares[i];
  switch (c.kind) {
    case 'feed': {
      if (st.hunger >= 90) { st.health = clamp(st.health - 5); st.fun = clamp(st.fun - 10); return 'overdo'; }
      const half = c.fam?.full != null && c.fam.full < 50 ? 0.5 : 1;
      if (st.hunger >= 75) { st.hunger = clamp(st.hunger + 10 * half); return 'weak'; }
      const fav = c.food === favorite;
      st.hunger = clamp(st.hunger + (fav ? 40 : 30) * half);
      if (fav) st.fun = clamp(st.fun + 5);
      return half < 1 ? 'weak' : 'good';
    }
    case 'bath': {
      if (st.clean >= 70 || within(cares, i, ['bath'], 6 * H) > 0) { st.fun = clamp(st.fun - 10); st.health = clamp(st.health - 2); return 'overdo'; }
      st.clean = clamp(st.clean + 50);
      st.fun = clamp(st.fun - 5);
      return 'good';
    }
    case 'sleep': {
      if (st.energy >= 70) return 'none';
      st.energy = clamp(st.energy + 40);
      return 'good';
    }
    case 'ball': {
      if (st.energy < 15) return 'none';
      if (within(cares, i, ['ball'], H) >= 3) { st.energy = clamp(st.energy - 15); st.fun = clamp(st.fun - 5); return 'overdo'; }
      st.fun = clamp(st.fun + 25); st.energy = clamp(st.energy - 10); st.hunger = clamp(st.hunger - 5);
      return 'good';
    }
    default: {
      const n = within(cares, i, ['pat', 'tickle', 'five'], 10 * 60000);
      if (n >= 6) { st.fun = clamp(st.fun - 8); return 'overdo'; }
      if (n >= 3) { st.fun = clamp(st.fun + 2); return 'weak'; }
      st.fun = clamp(st.fun + 6);
      return 'good';
    }
  }
}

/**
 * 推算到 now 的狀態。adoptedAt＝領養時間（舊寵物沒有時，從第一筆照顧開始算）；cares 只取領養之後的；favorite＝最愛的食物。
 * 也回傳每筆照顧的效果（effects[i] 對應排序後的 cares[i]）。
 */
export function petVitals(adoptedAt: string | null, caresIn: readonly PetCare[], now: string, favorite: string, rhythm?: PetRhythm): PetVitals & { effects: PetCareEffect[]; cares: PetCare[] } {
  const cares = caresIn.filter((c) => !adoptedAt || c.at >= adoptedAt).slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const startIso = adoptedAt ?? cares[0]?.at ?? null;
  const st: State = { ...PET_START, awake: 0 };
  const effects: PetCareEffect[] = [];
  if (!startIso) return { ...PET_START, phase: 'ok', downAt: null, diedAt: null, started: false, effects, cares };
  let t = Date.parse(startIso);
  const end = Math.max(t, Date.parse(now));
  let downAt: number | null = null;
  let diedAt: number | null = null;
  let fam: PetFam | null | undefined = null;
  const advance = (to: number) => {
    while (t < to && diedAt == null) {
      const step = Math.min(H, to - t);
      if (downAt == null) decay(st, step / H, t, fam, rhythm);
      t += step;
      if (downAt == null && st.health <= 0) downAt = t;
      if (downAt != null && t - downAt >= PET_RESCUE_HOURS * H) { diedAt = downAt + PET_RESCUE_HOURS * H; t = diedAt; }
    }
  };
  for (let i = 0; i < cares.length; i++) {
    const at = Math.min(Date.parse(cares[i].at), end);
    advance(at);
    if (diedAt != null) { effects.push('none'); continue; }
    if (cares[i].fam !== undefined) fam = cares[i].fam;
    st.awake = 0;
    if (downAt != null) {
      // 病倒時只有餵食、洗澡、睡覺有用：每次健康 +15，回到 30 就救回來
      const ok = cares[i].kind === 'feed' || cares[i].kind === 'bath' || cares[i].kind === 'sleep';
      if (ok) { apply(st, cares, i, favorite); st.health = clamp(st.health + 15); effects.push('good'); if (st.health >= 30) downAt = null; }
      else effects.push('none');
      continue;
    }
    effects.push(apply(st, cares, i, favorite));
    if (st.health <= 0) downAt = t;
  }
  advance(end);
  const r = (v: number) => Math.round(v);
  const phase: PetPhase = diedAt != null ? 'dead' : downAt != null ? 'down' : st.health < PET_SICK_BELOW ? 'sick' : 'ok';
  return {
    hunger: r(st.hunger), clean: r(st.clean), energy: r(st.energy), fun: r(st.fun), health: r(st.health), phase,
    downAt: downAt != null ? new Date(downAt).toISOString() : null, diedAt: diedAt != null ? new Date(diedAt).toISOString() : null, started: true, effects, cares,
  };
}

/** 下一筆照顧會有什麼效果（按下去之前先算，舞台據此播有效或拒絕的動作） */
export function petCareOutcome(adoptedAt: string | null, cares: readonly PetCare[], next: PetCare, favorite: string, rhythm?: PetRhythm): PetCareEffect {
  const v = petVitals(adoptedAt, [...cares, next], next.at, favorite, rhythm);
  const i = v.cares.findIndex((c) => c === next || (c.at === next.at && c.kind === next.kind));
  return v.effects[i] ?? 'none';
}

type VitalsLike = Pick<PetVitals, 'hunger' | 'clean' | 'energy' | 'fun' | 'health'> & { phase?: PetPhase };

/** 開心的門檻：四項需求都 ≥ 這個值 */
export const PET_FACE_HAPPY = 60;

/**
 * 主要表情（一次只顯示一個，依優先順序）：病倒（含過世）> 生病 > 餓 > 髒 > 想睡 > 無聊；
 * 都沒有時，四項需求都 ≥ 60 開心，其餘普通。門檻 30（PET_FACE_LOW）。
 */
export function petFace(v: VitalsLike): PetFace {
  const phase = v.phase ?? (v.health < PET_SICK_BELOW ? 'sick' : 'ok');
  if (phase === 'down' || phase === 'dead') return 'down';
  if (phase === 'sick') return 'sick';
  if (v.hunger < PET_FACE_LOW) return 'hungry';
  if (v.clean < PET_FACE_LOW) return 'dirty';
  if (v.energy < PET_FACE_LOW) return 'sleepy';
  if (v.fun < PET_FACE_LOW) return 'bored';
  return Math.min(v.hunger, v.clean, v.energy, v.fun) >= PET_FACE_HAPPY ? 'happy' : 'ok';
}

/** 舞台外觀：飽足＝飢餓、乾淨＝清潔、心情取心情、精力、健康中最低的；表情由 petFace 決定 */
export const petVitalsLook = (v: VitalsLike) => ({ full: v.hunger, clean: v.clean, mood: Math.min(v.fun, v.energy + 10, v.health), face: petFace(v) });

/** 領養後鎖定：種類、名字、天生外型（毛色、花紋、耳朵、體型、毛髮、眼睛、嘴巴、尾巴）；只能換配件、特徵與背景 */
export const PET_LOCKED_PARTS: ReadonlyArray<keyof PetParts> = ['habit', 'color', 'pattern', 'ears', 'body', 'fur', 'eyes', 'mouth', 'tail'];
export function checkPetLock(prev: { name: string; parts: PetParts }, next: { name: string; parts: PetParts }): string | null {
  if (prev.name !== next.name.trim()) return '領養後不能改名字';
  if (PET_LOCKED_PARTS.some((k) => prev.parts[k] !== next.parts[k])) return '領養後只能更換配件與背景';
  return null;
}

/** 陪伴天數（台北日期，領養當天算第 1 天） */
export function petDays(adoptedAt: string, until: string): number {
  const d = (iso: string) => Math.floor((Date.parse(iso) + 8 * H) / 86400000);
  return Math.max(1, d(until) - d(adoptedAt) + 1);
}

// ── 領養紀念日（issue 198）：滿月、每 100 天、每週年；全部由 AdoptedAt 推算，不存 ──

export type PetMilestoneKind = 'month' | 'days' | 'year';
export interface PetMilestone { kind: PetMilestoneKind; n: number; date: string; label: string }

const taipeiYmd = (iso: string) => new Date(Date.parse(iso) + 8 * H).toISOString().slice(0, 10);
const dayNo = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
const ymdOf = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** 這一天（台北日期 YYYY-MM-DD）是不是紀念日：週年 > 100 天 > 滿月（領養當天不算） */
export function petMilestoneOn(adoptedAt: string | null | undefined, date: string): PetMilestone | null {
  if (!adoptedAt || !Number.isFinite(Date.parse(adoptedAt)) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const a = taipeiYmd(adoptedAt), d = dayNo(date) - dayNo(a);
  if (d <= 0) return null;
  const years = Number(date.slice(0, 4)) - Number(a.slice(0, 4));
  // 2/29 領養：平年在 2/28 過週年
  const md = a.slice(5) === '02-29' && !leap(Number(date.slice(0, 4))) ? '02-28' : a.slice(5);
  if (years >= 1 && date.slice(5) === md) return { kind: 'year', n: years, date, label: `來家裡 ${years} 週年` };
  if (d % 100 === 0) return { kind: 'days', n: d, date, label: `來家裡 ${d} 天` };
  if (d === 30) return { kind: 'month', n: 1, date, label: '來家裡滿月' };
  return null;
}

/** 到今天為止過了的紀念日（新的在前） */
export function petMilestones(adoptedAt: string | null | undefined, today: string): PetMilestone[] {
  if (!adoptedAt || !Number.isFinite(Date.parse(adoptedAt)) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return [];
  const a = dayNo(taipeiYmd(adoptedAt)), end = dayNo(today), out: PetMilestone[] = [];
  for (let n = end; n > a; n--) { const m = petMilestoneOn(adoptedAt, ymdOf(n)); if (m) out.push(m); }
  return out;
}
