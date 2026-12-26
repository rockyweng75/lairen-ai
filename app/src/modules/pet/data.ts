import { addDays, normalizePet, normalizePetOwned, petPoints, type PetOwned, petFavoriteFood, petRhythm, petVitals, petWalkExp, petExp, petLevel, petStatus, weekStartOf, type PetCare, type PetChore, type PetExp, type PetNag, PET_NAG_EXPIRY_DAYS, type PetParts, type PetScene, type PetStatus, type PetWeek } from '@home/shared';
import { itemViews, remainingByBatch, type BatchRow } from '../inventory/data';
import type { LockKey } from '../../data/moduleLock';
import { enabledModuleKeys } from '../../data/modules';
import { itemsInRange, todoViews } from '../plans/data';
import { dueViews } from '../../data/history';
import { restockViews } from '../inventory/usage';
import { getRow, liveRows, type SyncState } from '../../data/sync';

/**
 * 電子寵物（issue 147）的資料：只存 Pet（名字、部位、背景），狀態與經驗值都由家裡現有的資料推算（docs/data-model.md §12）。
 * 刪掉的紀錄不算，所以復原家事時經驗值也會一起收回。
 */
export interface PetRow {
  id: string; name: string; parts: Partial<PetParts>; scene: Partial<PetScene>; isDeleted: boolean; createdAt: string; createdBy: string | null;
  /** 領養時間（生理需求從這時開始算；舊寵物沒有，從第一筆照顧開始） */
  adoptedAt?: string | null;
  /** 經驗值從這天起算（寵物過世後重新領養才有：等級從頭） */
  expSince?: string | null;
  /** 用小窩點數兌換的擺設（擺設 → 花的點數；重新領養時清空） */
  owned?: PetOwned | null;
}

/** 照顧紀錄（只新增；任何家人都可以照顧任何一隻） */
export interface PetCareRow extends PetCare { id: string; petId: string; isDeleted: boolean; createdAt: string; createdBy: string | null }
export const petCares = (s: SyncState, petId: string): PetCareRow[] => liveRows<PetCareRow>(s, 'petCare').filter((c) => c.petId === petId);

/** 推算某隻寵物現在的生理狀態 */
export function petVitalsOf(s: SyncState, petId: string, nowIso: string): ReturnType<typeof petVitals> | null {
  const p = getRow<PetRow>(s, 'pet', petId);
  if (!p || p.isDeleted) return null;
  return petVitals(p.adoptedAt ?? null, petCares(s, petId), nowIso, petFavoriteFood(petId), petRhythm(petId));
}

/** 紀念冊：過世的寵物 */
export interface PetMemorialRow { id: string; memberId: string; name: string; parts: Partial<PetParts>; adoptedAt: string | null; diedAt: string; level: number; days: number; isDeleted: boolean; createdAt: string }
export const petMemorials = (s: SyncState, memberId?: string): PetMemorialRow[] =>
  liveRows<PetMemorialRow>(s, 'petMemorial').filter((m) => !memberId || m.memberId === memberId).sort((a, b) => (a.diedAt < b.diedAt ? 1 : -1));

/** 台北日期（UTC ISO → YYYY-MM-DD） */
export const taipeiDate = (iso: string) => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 10);

/** 全家共同的狀態；模組停用或「看不到」（已上鎖還沒解鎖）時那一項不算 */
export function familyPetStatus(s: SyncState, today: string, hidden: ReadonlySet<LockKey> = new Set()): PetStatus {
  const on = new Set(enabledModuleKeys(s));
  const use = (k: 'inventory' | 'plans') => on.has(k) && !hidden.has(k);
  let inventory: { tracked: number; low: number; expired: number } | null = null;
  if (use('inventory')) {
    const items = itemViews(s).filter((i) => i.trackingType === 'Consumable');
    const tracked = items.filter((i) => i.safetyStock != null && i.safetyStock > 0);
    const live = new Set(items.map((i) => i.id));
    const rem = remainingByBatch(s);
    const expired = liveRows<BatchRow>(s, 'batch').filter((b) => live.has(b.itemId) && (rem.get(b.id) ?? 0) > 0 && !!b.expiryDate && b.expiryDate < today).length;
    inventory = { tracked: tracked.length, low: tracked.filter((i) => i.low).length, expired };
  }
  let plans: { weekTotal: number; weekDone: number; overdue: number; dueSoon: number } | null = null;
  if (use('plans')) {
    const week = itemsInRange(s, weekStartOf(today), today, null);
    const todos = todoViews(s, null, today);
    const soon = addDays(today, 3);
    plans = {
      weekTotal: week.length,
      weekDone: week.filter((x) => x.done).length,
      overdue: todos.filter((x) => x.group === 'overdue').length,
      dueSoon: todos.filter((x) => x.due && x.due >= today && x.due <= soon).length,
    };
  }
  return petStatus({ inventory, plans });
}

interface Who { createdBy: string | null; createdAt: string }

/** 家事紀錄 → 經驗值來源（不分模組是否開啟：做過的家事都算） */
export function petChores(s: SyncState): PetChore[] {
  const out: PetChore[] = [];
  const add = (kind: PetChore['kind'], r: Who, key: string, members: Array<string | null | undefined>) => {
    const m = [...new Set(members.filter((x): x is string => !!x))];
    if (m.length) out.push({ kind, date: taipeiDate(r.createdAt), members: m, key });
  };
  for (const c of liveRows<Who & { id: string; eventId: string; completedBy?: string | null; purchaseId?: string | null }>(s, 'planCompletion')) {
    if (c.purchaseId) continue; // 採購完成時一起打勾的預約採購，算在採購
    const e = getRow<{ assignees?: string[]; isDeleted: boolean }>(s, 'planEvent', c.eventId);
    add('todo', c, c.id, [c.completedBy ?? c.createdBy, ...(e && !e.isDeleted ? e.assignees ?? [] : [])]);
  }
  const purchaseOps = new Set<string>();
  for (const p of liveRows<Who & { id: string; ownerUserId?: string | null; operationId?: string | null }>(s, 'purchase')) {
    if (p.operationId) purchaseOps.add(p.operationId);
    if (!p.ownerUserId) add('purchase', p, p.id, [p.createdBy]);
  }
  for (const t of liveRows<Who & { id: string; itemId: string; type: string; operationId?: string | null }>(s, 'transaction')) {
    // 採購入庫已算在採購；同一物品同一天整理只算一次
    if (t.type === 'In' && t.operationId && purchaseOps.has(t.operationId)) continue;
    if (['In', 'Use', 'Discard', 'Adjust'].includes(t.type)) add('stock', t, t.itemId, [t.createdBy]);
  }
  for (const e of liveRows<Who & { id: string; type: string }>(s, 'assetEvent')) if (e.type === 'Maintenance' || e.type === 'ConsumableReplace' || e.type === 'Repair') add('care', e, e.id, [e.createdBy]);
  for (const r of liveRows<Who & { id: string; type: string; userId?: string | null }>(s, 'vehicleRecord')) if (r.type === 'Service') add('care', r, r.id, [r.userId ?? r.createdBy]);
  for (const m of liveRows<Who & { id: string; memberId: string }>(s, 'mealCheck')) add('reply', m, m.id, [m.memberId]);
  for (const v of liveRows<Who & { id: string; memberId: string }>(s, 'pollVote')) add('reply', v, v.id, [v.memberId]);
  for (const l of liveRows<Who & { id: string; ownerUserId: string | null; source?: string | null }>(s, 'ledgerEntry')) if (!l.ownerUserId && (!l.source || l.source === 'Manual')) add('ledger', l, l.id, [l.createdBy]);
  // issue 147 帶寵物出門：散步依步數給經驗值（紀錄只有步數、分鐘，不含位置）
  for (const w of liveRows<Who & { id: string; memberId: string; date: string; steps: number }>(s, 'petWalk')) {
    if (w.memberId && w.memberId === w.createdBy) out.push({ kind: 'walk', date: w.date, members: [w.memberId], key: w.id, exp: petWalkExp(w.steps) });
  }
  return out;
}

export interface PetWalkRow { id: string; memberId: string; date: string; steps: number; minutes: number; meters?: number; isDeleted: boolean; createdAt: string; createdBy: string | null }

/** 最近的散步紀錄（全家，新的在前） */
export const petWalks = (s: SyncState, limit = 20): PetWalkRow[] =>
  liveRows<PetWalkRow>(s, 'petWalk').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, limit);

/** 每週全家完成率（只到今天為止、最多回推 52 週） */
export function petWeeks(s: SyncState, today: string): PetWeek[] {
  const thisWeek = weekStartOf(today);
  const from = addDays(thisWeek, -7 * 52);
  const map = new Map<string, PetWeek>();
  for (const x of itemsInRange(s, from, today, null)) {
    const w = weekStartOf(x.date);
    const row = map.get(w) ?? map.set(w, { start: w, total: 0, done: 0 }).get(w)!;
    row.total++;
    if (x.done) row.done++;
  }
  return [...map.values()].sort((a, b) => (a.start < b.start ? -1 : 1));
}

export interface PetView {
  id: string;
  memberName: string;
  name: string;
  parts: PetParts;
  scene: PetScene;
  exp: PetExp;
  level: ReturnType<typeof petLevel>;
  createdAt: string;
  adoptedAt: string | null;
  /** 兌換過的擺設與剩下的小窩點數（經驗值減掉花掉的） */
  owned: PetOwned;
  points: number;
}

/** 全家的寵物（每位成員一隻，id＝成員 id）；成員已移除的不列 */
export function petViews(s: SyncState, today: string): PetView[] {
  const members = new Map(liveRows<{ id: string; displayName: string }>(s, 'member').map((m) => [m.id, m.displayName]));
  const chores = petChores(s);
  const weeks = petWeeks(s, today);
  return liveRows<PetRow>(s, 'pet')
    .filter((p) => members.has(p.id))
    .map((p) => {
      const { parts, scene } = normalizePet(p.parts, p.scene);
      const since = p.expSince ? taipeiDate(p.expSince) : null;
      const exp = petExp(since ? chores.filter((c) => c.date >= since) : chores, p.id, since ? weeks.filter((w) => w.start >= since) : weeks, today);
      const owned = normalizePetOwned(p.owned);
      return { id: p.id, memberName: members.get(p.id) ?? '', name: p.name, parts, scene, exp, level: petLevel(exp.total), createdAt: p.createdAt, adoptedAt: p.adoptedAt ?? null, owned, points: petPoints(exp.total, owned) };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

/** 還沒領養時用來檢查等級（新寵物 Lv.1，但經驗值是成員過去的家事累積） */
export function memberPetLevel(s: SyncState, memberId: string, today: string): number {
  return petLevel(petExp(petChores(s), memberId, petWeeks(s, today), today).total).level;
}

/**
 * 寵物提醒家事的候選（issue 204）：3 天內到期（含已過期）的批次、低於安全存量或推估快用完的耗材。
 * 物品模組停用或上鎖時不提。
 */
export function petNagCandidates(s: SyncState, today: string, hidden: ReadonlySet<LockKey> = new Set()): PetNag[] {
  if (!enabledModuleKeys(s).includes('inventory') || hidden.has('inventory')) return [];
  const out: PetNag[] = [];
  for (const d of dueViews(s, today)) if (d.kind === 'expiry' && d.days <= PET_NAG_EXPIRY_DAYS) out.push({ key: d.key, kind: 'expiry', itemId: d.itemId, name: d.title, days: d.days });
  const items = itemViews(s);
  const low = new Set(items.filter((i) => i.low).map((i) => i.id));
  for (const i of items) if (low.has(i.id)) out.push({ key: `low:${i.id}`, kind: 'restock', itemId: i.id, name: i.name });
  for (const r of restockViews(s, today, low)) out.push({ key: `low:${r.item.id}`, kind: 'restock', itemId: r.item.id, name: r.item.name });
  return out;
}
