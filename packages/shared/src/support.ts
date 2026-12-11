/**
 * 支持開發、未來計畫、許願板（#55）。
 * - 公開 JSON（GitHub Actions 每天產生）：許願與票數、回報狀態、集資進度；App 最多一天讀一次，離線用上次結果
 * - 未來計畫清單內建在 App（隨版本更新），票數從許願板對應的 issue 取得
 * - 贊助不解鎖任何功能；Google Play 自由贊助的價格選項見 SUPPORT_TIERS（#55-B 接上購買）
 */

// ── 1. 自由贊助：價格選項 ─────────────────────────────

/** Google Play 一個一次性商品下的價格選項（NT$）；輸入任意金額時對應到最接近的一個 */
export const SUPPORT_TIERS = [30, 60, 90, 120, 150, 200, 300, 500, 800, 1000, 1500, 2000, 3000] as const;
export type SupportTier = (typeof SUPPORT_TIERS)[number];

/** 最接近的價格選項；一樣近時取較低的；不是正數時回傳最低 */
export function nearestTier(amount: number): SupportTier {
  if (!Number.isFinite(amount) || amount <= SUPPORT_TIERS[0]) return SUPPORT_TIERS[0];
  let best: SupportTier = SUPPORT_TIERS[0];
  for (const t of SUPPORT_TIERS) if (Math.abs(t - amount) < Math.abs(best - amount)) best = t;
  return best;
}

/** 網頁版與非 Play 安裝版的外部贊助連結（金額可自訂） */
export const SPONSOR_URL = 'https://github.com/sponsors/rockyweng75';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=tw.lairen.app';
export const PLAY_STORE_MARKET_URL = 'market://details?id=tw.lairen.app';

// ── 2. 公開 JSON ──────────────────────────────────────

export type WishState = 'wish' | 'evaluating' | 'planned' | 'done' | 'declined';
export const WISH_STATE_LABEL: Record<WishState, string> = { wish: '許願中', evaluating: '評估中', planned: '已排入', done: '已完成', declined: '暫不考慮' };

export interface Wish { issue: number; title: string; votes: number; state: WishState; createdAt: string; note?: string }

export type GoalId = 'relay' | 'platforms' | 'features';
export interface GoalProgress { raised: number; target: number }

export interface SupportPublic {
  v: 1;
  updatedAt: string;
  wishes: Wish[];
  goals: Partial<Record<GoalId, GoalProgress>>;
  /** 回報狀態（與 #86「我的回報」同格式，可共用同一個網址） */
  issues: Record<string, { state: 'open' | 'fixed' | 'closed'; version?: string }>;
}

const WISH_STATES = Object.keys(WISH_STATE_LABEL) as WishState[];
const GOAL_IDS: GoalId[] = ['relay', 'platforms', 'features'];
const isoLike = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const nonNeg = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** 解析公開 JSON：格式不對回傳 null；個別壞掉的項目略過（最多 200 筆許願） */
export function parseSupportPublic(json: unknown): SupportPublic | null {
  const j = json as Record<string, unknown> | null;
  if (!j || typeof j !== 'object' || j.v !== 1 || !isoLike(j.updatedAt)) return null;
  const wishes: Wish[] = [];
  for (const w of Array.isArray(j.wishes) ? j.wishes.slice(0, 200) : []) {
    const o = w as Record<string, unknown>;
    const issue = nonNeg(o?.issue);
    const votes = nonNeg(o?.votes);
    const title = clean(o?.title, 80);
    if (!issue || votes === null || !title || !WISH_STATES.includes(o.state as WishState) || !isoLike(o.createdAt)) continue;
    const note = clean(o.note, 120);
    wishes.push({ issue, title, votes, state: o.state as WishState, createdAt: o.createdAt as string, ...(note ? { note } : {}) });
  }
  const goals: SupportPublic['goals'] = {};
  const g = (j.goals ?? {}) as Record<string, unknown>;
  for (const id of GOAL_IDS) {
    const o = g[id] as Record<string, unknown> | undefined;
    const raised = nonNeg(o?.raised);
    const target = nonNeg(o?.target);
    if (raised !== null && target) goals[id] = { raised, target };
  }
  const issues: SupportPublic['issues'] = {};
  const is = (j.issues ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(is)) {
    const o = v as Record<string, unknown>;
    if (!/^\d+$/.test(k) || !['open', 'fixed', 'closed'].includes(String(o?.state))) continue;
    issues[k] = { state: o.state as 'open' | 'fixed' | 'closed', ...(typeof o.version === 'string' ? { version: clean(o.version, 20) } : {}) };
  }
  return { v: 1, updatedAt: j.updatedAt as string, wishes, goals, issues };
}

/** 公開 JSON 的讀取時機：成功後 24 小時內不再讀；失敗後 6 小時內不重試 */
export const SUPPORT_REFRESH_MS = 24 * 3600_000;
export const SUPPORT_RETRY_MS = 6 * 3600_000;
export function shouldRefreshSupport(state: { fetchedAt?: number | null; failedAt?: number | null }, now: number): boolean {
  if (state.fetchedAt && now - state.fetchedAt < SUPPORT_REFRESH_MS) return false;
  if (state.failedAt && now - state.failedAt < SUPPORT_RETRY_MS) return false;
  return true;
}

// ── 3. 許願板排序 ────────────────────────────────────

export type WishSort = 'votes' | 'newest' | 'planned';
/** 票數最多（同票較新的在前）／最新／已排入計畫（評估中、已排入、已完成，依票數）；暫不考慮的只在最新裡出現 */
export function sortWishes(list: Wish[], sort: WishSort): Wish[] {
  const newest = (a: Wish, b: Wish) => b.createdAt.localeCompare(a.createdAt) || b.issue - a.issue;
  const byVotes = (a: Wish, b: Wish) => b.votes - a.votes || newest(a, b);
  if (sort === 'newest') return [...list].sort(newest);
  if (sort === 'planned') return list.filter((w) => w.state === 'evaluating' || w.state === 'planned' || w.state === 'done').sort(byVotes);
  return list.filter((w) => w.state !== 'declined' && w.state !== 'done').sort(byVotes);
}

/** 每月評估：贊助者票最多、還在許願中的一項 */
export const topWish = (list: Wish[]): Wish | null => sortWishes(list, 'votes').find((w) => w.state === 'wish') ?? null;

// ── 4. 集資目標 ──────────────────────────────────────

export interface FundingGoal { id: GoalId; title: string; description: string }
/** 依序：① 代理資料伺服器 ② 其他平台 ③ 更多功能（許願板票數最高項目） */
export const FUNDING_GOALS: FundingGoal[] = [
  { id: 'relay', title: '代理資料伺服器', description: '幫大家代查交通、天氣等需要金鑰的公開資料，不用每個家庭自己申請；不經手家裡的資料。' },
  { id: 'platforms', title: '其他平台', description: 'iPhone、桌機與網頁正式版，讓家裡用不同裝置的人也能一起用。' },
  { id: 'features', title: '更多功能', description: '依許願板贊助者票數最高的項目，排入下一個開發的功能。' },
];

export interface GoalView { goal: FundingGoal; progress: GoalProgress | null; percent: number | null; label: string }
const ntd = (n: number) => `NT$ ${n.toLocaleString('en-US')}`;
export function goalViews(data: SupportPublic | null, top: Wish | null = data ? topWish(data.wishes) : null): GoalView[] {
  return FUNDING_GOALS.map((goal) => {
    const p = data?.goals[goal.id] ?? null;
    const goalWithTop = goal.id === 'features' && top ? { ...goal, description: `${goal.description}目前最高：${top.title}。` } : goal;
    if (!p) return { goal: goalWithTop, progress: null, percent: null, label: '目標金額尚未公布' };
    const percent = Math.min(100, Math.floor((p.raised / p.target) * 100));
    return { goal: goalWithTop, progress: p, percent, label: `${ntd(p.raised)}／${ntd(p.target)}・${percent}%` };
  });
}

// ── 5. 未來計畫（內建，隨版本更新） ─────────────────────

export type RoadmapState = 'doing' | 'next' | 'funding' | 'idea' | 'done';
export const ROADMAP_STATE_LABEL: Record<RoadmapState, string> = { doing: '進行中', next: '規劃中', funding: '集資後進行', idea: '考慮中', done: '已完成' };
export interface RoadmapItem { id: string; title: string; description: string; state: RoadmapState; wish?: number; goal?: GoalId; when?: string }

export const ROADMAP_UPDATED = '2026-12-11';
export const ROADMAP: RoadmapItem[] = [
  { id: 'release', title: '實機測試與上架', description: '推播、拍照辨識、桌面小工具、寵物與 AR 在 Android 手機上逐項驗證，準備上 Google Play。', state: 'doing' },
  { id: 'support', title: '支持開發與許願板', description: '自由贊助、集資目標，贊助者可以在 App 裡許願、投票。', state: 'doing' },
  { id: 'car', title: '車輛補強', description: '保費分期繳、電動機車免驗、強制險過期警示、新車驗車建議。', state: 'next' },
  { id: 'circle', title: '親友圈：贈送、徵求、合購', description: '在親友圈裡送出用不到的東西、徵求想借的物品、一起合購。', state: 'next' },
  { id: 'messages', title: '家庭訊息', description: '家人之間的留言與私訊，走現有同步、端對端加密。', state: 'next' },
  { id: 'appfunctions', title: '手機助理快捷操作', description: '用 Android 系統的助理直接記帳、加待買，需要確認才寫入。', state: 'next' },
  { id: 'proxy', title: '代理資料伺服器', description: '不用自己申請金鑰也能查交通與天氣等資料。', state: 'funding', goal: 'relay' },
  { id: 'platforms', title: 'iPhone、桌機與網頁正式版', description: '家裡用不同裝置的人也能一起用。', state: 'funding', goal: 'platforms' },
  { id: 'features', title: '許願板票數最高的功能', description: '每月挑贊助者票最多的一項評估，結果寫在這裡。', state: 'funding', goal: 'features' },
  { id: 'lan', title: '區網直連同步', description: '在家連同一個 Wi-Fi 就能同步，不經任何伺服器；需要實機驗證。', state: 'idea' },
  { id: 'life-query', title: '助手生活查詢', description: '問助手紫外線、日出日落、農民曆、節日、放不放假。', state: 'done', when: '2026-12' },
  { id: 'nas', title: 'NAS 同步中繼', description: '在 Synology、QNAP 上用 Docker 架家裡的同步中繼，掃 QR Code 配對。', state: 'done', when: '2026-12' },
  { id: 'tools', title: '小工具', description: '賣場比價、分帳、耗電評估、計時器、晚餐轉盤、剩食料理。', state: 'done', when: '2026-12' },
  { id: 'pet', title: '電子寵物', description: '全家一起養的寵物，帶出門散步、合照。', state: 'done', when: '2026-12' },
];

export type RoadmapTab = 'upcoming' | 'idea' | 'done';
const TAB_STATES: Record<RoadmapTab, RoadmapState[]> = { upcoming: ['doing', 'next', 'funding'], idea: ['idea'], done: ['done'] };
export interface RoadmapView extends RoadmapItem { votes: number | null }
/** 分頁內依狀態排序（進行中→規劃中→集資後進行），附上對應許願的票數 */
export function roadmapFor(tab: RoadmapTab, data: SupportPublic | null, items: RoadmapItem[] = ROADMAP): RoadmapView[] {
  const order = TAB_STATES[tab];
  return items
    .filter((i) => order.includes(i.state))
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
    .map((i) => ({ ...i, votes: i.wish && data ? (data.wishes.find((w) => w.issue === i.wish)?.votes ?? null) : null }));
}
