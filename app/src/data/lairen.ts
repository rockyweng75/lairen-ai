import { BILL_FREQUENCY_LABEL, RETIRED_LABEL, contactCategoryLabel, normalizePhone, intentModuleKey, LEDGER_CATEGORIES, ruleConfident, ruleParse, type IntentModule, type QuickContext } from '@home/shared';
import { itemViews } from '../modules/inventory/data';
import { entryViews } from '../modules/ledger/data';
import { billViews } from '../modules/ledger/bills';
import { anniversaries } from '../modules/plans/anniversaries';
import { polls } from '../modules/plans/polls';
import type { LockKey } from './moduleLock';
import { liveRows, getRow, type SyncState } from './sync';
import { vehicles } from '../modules/vehicle/data';
import { searchContacts, type ContactView } from './contacts';

/**
 * ＃107「來人」統一入口：萬用輸入列的分流、本機搜尋、情境、最近與釘選（純函式，可測）。
 * 搜尋只在這台裝置的資料上做；上鎖或停用模組的結果不出現；不搜個人帳。
 */

export type HitKind = 'item' | 'asset' | 'entry' | 'bill' | 'plan' | 'todo' | 'anniversary' | 'poll' | 'goal' | 'vehicle' | 'pet' | 'contact';
export interface SearchHit { key: string; kind: HitKind; module: IntentModule | 'contacts'; title: string; sub: string; href: string }

const KIND_LABEL: Record<HitKind, string> = { item: '物品', asset: '設備', entry: '帳目', bill: '固定支出', plan: '行程', todo: '待辦', anniversary: '紀念日', poll: '調查', goal: '目標', vehicle: '車輛', pet: '寵物', contact: '聯絡人' };
export const hitKindLabel = (k: HitKind) => KIND_LABEL[k];

/**
 * issue 106：contacts＝這台看得到的聯絡人（含本人的私人聯絡人，由畫面用個人金鑰解開後傳入）；
 * 通訊錄上鎖且還沒解鎖時不搜尋；家人的私人聯絡人本來就解不開、不會出現。
 */
export function searchAll(s: SyncState, query: string, opts: { hidden: ReadonlySet<LockKey>; enabled: (m: IntentModule) => boolean; limit?: number; contacts?: ContactView[] }): SearchHit[] {
  const q = query.trim().replace(/^#/, '');
  if (!q) return [];
  const ok = (m: IntentModule) => opts.enabled(m) && !opts.hidden.has(m);
  const has = (v: string | null | undefined) => !!v && v.includes(q);
  const out: SearchHit[] = [];
  if (ok('inventory')) {
    for (const it of itemViews(s)) {
      if (!has(it.name) && !it.tags.some(has)) continue;
      const asset = it.trackingType === 'Asset';
      out.push({ key: `item:${it.id}`, kind: asset ? 'asset' : 'item', module: 'inventory', title: it.name, sub: asset ? '設備' : `還有 ${Math.round(it.stock * 100) / 100} ${it.baseUnit}`, href: asset ? `/asset/${it.id}` : `/item/${it.id}` });
    }
  }
  if (ok('ledger')) {
    // 只搜共用帳（個人帳不解密、不出現在搜尋）
    for (const e of entryViews(s, null, () => null)) {
      const cat = LEDGER_CATEGORIES.find((c) => c.key === e.category)?.name ?? '';
      if (!has(e.note) && !has(cat)) continue;
      out.push({ key: `entry:${e.id}`, kind: 'entry', module: 'ledger', title: e.note || cat, sub: `${e.date.replace(/-/g, '/')}・${e.amount != null ? `NT$ ${e.amount.toLocaleString('en-US')}` : '金額待補'}`, href: '/ledger' });
    }
    // 固定支出（issue 81）：同樣只搜共用的
    for (const b of billViews(s, null, null)) {
      if (!has(b.name)) continue;
      out.push({ key: `bill:${b.id}`, kind: 'bill', module: 'ledger', title: b.name, sub: [BILL_FREQUENCY_LABEL[b.frequency], `${b.dueDay} 日`, b.active ? null : '已停用'].filter(Boolean).join('・'), href: '/ledger/bills' });
    }
  }
  if (ok('plans')) {
    // 待辦直接打開那一筆；行程跳到那一天
    for (const p of liveRows<{ id: string; kind?: string; title: string; startDate: string }>(s, 'planEvent')) {
      if (!has(p.title)) continue;
      const todo = p.kind === 'Todo';
      out.push({ key: `plan:${p.id}`, kind: todo ? 'todo' : 'plan', module: 'plans', title: p.title, sub: p.startDate.replace(/-/g, '/'), href: todo ? `/plans/todos?open=${p.id}` : `/plans?date=${p.startDate}` });
    }
    // 出席調查（issue 80）、存錢目標（不顯示金額）
    for (const v of polls(s)) {
      if (!has(v.title)) continue;
      out.push({ key: `poll:${v.id}`, kind: 'poll', module: 'plans', title: v.title, sub: v.adoptedOption ? '已決定' : `截止 ${Number(v.deadline.slice(5, 7))}/${Number(v.deadline.slice(8, 10))}`, href: `/polls/${v.id}` });
    }
    for (const g of liveRows<{ id: string; name: string; targetDate: string }>(s, 'savingsGoal')) {
      if (!has(g.name)) continue;
      out.push({ key: `goal:${g.id}`, kind: 'goal', module: 'plans', title: g.name, sub: `目標日 ${g.targetDate.replace(/-/g, '/')}`, href: '/plans/goals' });
    }
    // 紀念日（issue 80 ③）
    for (const a of anniversaries(s)) {
      if (!has(a.name)) continue;
      out.push({ key: `anniversary:${a.id}`, kind: 'anniversary', module: 'plans', title: a.name, sub: `${a.lunar ? '農曆 ' : ''}${a.month}/${a.day}`, href: '/anniversaries' });
    }
  }
  if (ok('vehicle')) {
    for (const v of vehicles(s)) {
      if (!has(v.name) && !has(v.plate)) continue;
      out.push({ key: `vehicle:${v.id}`, kind: 'vehicle', module: 'vehicle', title: v.name, sub: [`${v.odometer.toLocaleString('en-US')} km`, v.retired ? RETIRED_LABEL[v.retired] : null].filter(Boolean).join('・'), href: '/vehicle' });
    }
  }
  if (ok('pet')) {
    // 電子寵物（issue 147）：每位成員一隻（id＝成員 id），成員已移除的不列
    const members = new Map(liveRows<{ id: string; displayName: string }>(s, 'member').map((m) => [m.id, m.displayName]));
    for (const p of liveRows<{ id: string; name: string }>(s, 'pet')) {
      if (!members.has(p.id) || !has(p.name)) continue;
      out.push({ key: `pet:${p.id}`, kind: 'pet', module: 'pet', title: p.name, sub: `${members.get(p.id)}的寵物`, href: '/pet' });
    }
  }
  if (opts.contacts && !opts.hidden.has('contacts')) {
    for (const c of searchContacts(opts.contacts, q)) {
      const phone = c.phones.map((p) => normalizePhone(p.number)?.display).find(Boolean);
      out.push({ key: `contact:${c.id}`, kind: 'contact', module: 'contacts', title: c.name, sub: [contactCategoryLabel(c.category), c.private ? '私人' : null, phone].filter(Boolean).join('・'), href: `/contacts?open=${encodeURIComponent(c.id)}` });
    }
  }
  // 名稱完全相同、開頭相同的排前面
  const score = (h: SearchHit) => (h.title === q ? 0 : h.title.startsWith(q) ? 1 : 2);
  return out.sort((a, b) => score(a) - score(b)).slice(0, opts.limit ?? 8);
}

export type Section = 'quick' | 'search' | 'ask' | 'recent';

/**
 * 輸入分流：空白顯示快速指令與最近；看得懂的指令（記一筆、加油…）「問來人」排第一；
 * 有搜尋結果時搜尋排第一；其他交給「問來人」。有輸入時一定有「問來人」。
 */
export function routeInput(query: string, hits: number, today: string): Section[] {
  const q = query.trim();
  if (!q) return ['quick', 'recent'];
  const intent = ruleParse(q, { today });
  const command = intent.intent !== 'query_stock' && ruleConfident(intent);
  if (command) return ['ask', 'search', 'quick'];
  if (hits > 0) return ['search', 'ask', 'quick'];
  return ['ask', 'quick'];
}

/** 依目前畫面推測情境（快速指令排序、情境標籤） */
export function contextFromPath(path: string): { ctx: QuickContext; label: string; itemId?: string } | null {
  if (path.startsWith('/ledger')) return { ctx: 'ledger', label: '家計簿' };
  if (path.startsWith('/plans')) return { ctx: 'plans', label: '家庭計劃' };
  if (path.startsWith('/vehicle')) return { ctx: 'vehicle', label: '車輛' };
  if (path.startsWith('/life')) return { ctx: 'life', label: '生活資訊' };
  const item = path.match(/^\/item\/([^/?]+)/);
  if (item) return { ctx: 'item', label: '這個物品', itemId: item[1] };
  // #63：今天（/home）是跨模組首頁，不帶模組情境
  if (/^\/(items|shopping|locations|due|used-up|asset)/.test(path)) return { ctx: 'inventory', label: '居家倉管' };
  return null;
}

/** 物品頁的情境建議：「衛生紙還剩多少」 */
export function itemSuggestions(s: SyncState, itemId: string): string[] {
  const it = getRow<{ name: string; trackingType: string }>(s, 'item', itemId);
  if (!it) return [];
  return it.trackingType === 'Asset' ? [`${it.name}保養`, `${it.name}維修`] : [`${it.name}還剩多少`, `${it.name}用完了`, `買了${it.name}`];
}

// ── 最近與釘選（只存在這台裝置：lairen.recent） ──

export const RECENT_KEY = 'lairen.recent';
export const RECENT_MAX = 8;
export const PIN_MAX = 6;
export interface RecentState { recent: string[]; pinned: string[] }
export const EMPTY_RECENT: RecentState = { recent: [], pinned: [] };

export function pushRecent(st: RecentState, text: string): RecentState {
  const q = text.trim().slice(0, 100);
  if (!q) return st;
  return { ...st, recent: [q, ...st.recent.filter((x) => x !== q)].slice(0, RECENT_MAX) };
}

export function togglePin(st: RecentState, text: string): RecentState {
  const q = text.trim();
  if (st.pinned.includes(q)) return { ...st, pinned: st.pinned.filter((x) => x !== q) };
  return { ...st, pinned: [q, ...st.pinned].slice(0, PIN_MAX) };
}

/** 最近與釘選的指令：用到上鎖模組的不列（標題可能有帳目內容）；釘選在前、不重複 */
export function visibleRecent(st: RecentState, hidden: ReadonlySet<LockKey>, today: string): Array<{ text: string; pinned: boolean }> {
  const ok = (q: string) => {
    const m = intentModuleKey(ruleParse(q, { today }));
    return !m || !hidden.has(m);
  };
  const pins = st.pinned.filter(ok).map((text) => ({ text, pinned: true }));
  const rest = st.recent.filter((x) => !st.pinned.includes(x) && ok(x)).map((text) => ({ text, pinned: false }));
  return [...pins, ...rest];
}
