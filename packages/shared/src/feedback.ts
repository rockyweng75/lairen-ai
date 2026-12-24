import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { isPrivateHost, redact } from './security';
import { trimTrailing } from './trim';

/**
 * 回報問題與診斷日誌（#86）：純函式、沒有平台相依。
 * - 日誌每筆只有四個欄位 at／level／cat／msg，寫入時就模糊化（App 的 diagLog 呼叫 obfuscate）
 * - 組裝回報時再模糊化一次；Apps Script（feedback/Code.js）收到後再跑一次 scrub（與這裡的規則同步，有測試比對）
 * 模糊化順序：網址只留主機 → redact() → 名稱換代號 → UUID 截斷 → IP／座標 → 檔案路徑
 */

// ── 1. 日誌 ─────────────────────────────────────────────

export type DiagLevel = 'error' | 'warn' | 'info';
export type DiagCat = 'error' | 'nav' | 'sync' | 'fetch' | 'app';
export interface DiagEntry {
  /** ISO 時間到秒 */
  at: string;
  level: DiagLevel;
  cat: DiagCat;
  /** 已模糊化，最多 DIAG_MSG_MAX 字 */
  msg: string;
}

export const DIAG_LIMIT = 300;
export const DIAG_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
export const DIAG_MSG_MAX = 500;
export const DIAG_CATS: DiagCat[] = ['error', 'nav', 'sync', 'fetch', 'app'];
export const DIAG_CAT_LABEL: Record<DiagCat, string> = { error: '錯誤與警告', nav: '畫面切換', sync: '同步', fetch: '外部資料', app: 'App 狀態' };

/** ISO 時間到秒（去掉毫秒） */
export const isoSecond = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** 環狀緩衝：只留 2 天內、最近 300 筆（依時間排序，舊的先丟） */
export function pruneDiag(entries: DiagEntry[], now: number, limit = DIAG_LIMIT, maxAge = DIAG_MAX_AGE_MS): DiagEntry[] {
  const fresh = entries.filter((e) => {
    const t = Date.parse(e.at);
    return Number.isFinite(t) && now - t <= maxAge && t - now <= 60_000;
  });
  return fresh.length > limit ? fresh.slice(fresh.length - limit) : fresh;
}

/** 讀回儲存的日誌時檢查格式（壞掉的筆數直接丟掉） */
export function normalizeDiag(raw: unknown): DiagEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is DiagEntry =>
    !!e && typeof e === 'object' && typeof (e as DiagEntry).at === 'string' && typeof (e as DiagEntry).msg === 'string'
    && ['error', 'warn', 'info'].includes((e as DiagEntry).level) && DIAG_CATS.includes((e as DiagEntry).cat));
}

// ── 2. 路由（畫面切換麵包屑） ─────────────────────────────

/**
 * 路由路徑只留「固定的英文段落」：id、數字、非英數段落一律換成 `:id`，查詢參數與 # 去掉。
 * 例：/item/0b9c…?from=scan → /item/:id
 */
export function sanitizeRoute(path: string): string {
  const p = String(path ?? '').split(/[?#]/)[0];
  const segs = p.split('/').filter(Boolean).map((s) => (/^[a-z][a-z-]{0,23}$/.test(s) || /^\([a-z-]+\)$/.test(s) ? s : ':id'));
  return `/${segs.join('/')}`;
}

// ── 3. 模糊化 ───────────────────────────────────────────

const URL_RE = /\b(?:https?|wss?|ftp):\/\/(?:[^\s"'<>()[\]]|\[已遮蔽:[a-zA-Z]+\])+/gi;
const UUID_RE = /\b([0-9a-f]{4})[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** 16～39 字、含數字的 hex（其他資料 id；40 字以上 redact 已遮） */
const HEXID_RE = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])([0-9a-f]{4})[0-9a-f]{12,35}\b/gi;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
/** IPv6：完整 5～8 組，或含「::」的縮寫（避免把 12:34:56 這種時間當成 IP） */
const IPV6_RE = /(^|[^\w:])((?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?|::1)(?![\w:])/gi;
/** 座標：25.0330, 121.5654（小數 3 位以上） */
const COORD_RE = /-?\b\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}\b/g;
const PATH_RULES: RegExp[] = [
  /\/data\/(?:user\/\d+|data)\/[^\s/"']+/g,
  /\/storage\/emulated\/\d+/g,
  /\/(?:Users|home)\/[^\s/"']+/g,
  /\b[A-Za-z]:\\Users\\[^\s\\"']+/g,
  /file:\/\/\/?/g,
];

/** 網址的主機（私有網段＝家用網路） */
export function hostLabel(host: string): string {
  return isPrivateHost(host) ? '家用網路' : host.toLowerCase().replace(/\.$/, '');
}

/** 網址 → 只留主機：不留路徑、查詢、權杖、帳密 */
export function stripUrls(s: string): string {
  return s.replace(URL_RE, (m) => {
    try {
      return hostLabel(new URL(m).hostname.replace(/^\[|\]$/g, ''));
    } catch {
      return '[網址]';
    }
  });
}

/** 名稱代號的種類（顯示在代號前面：物品#3） */
export type AliasKind = '家庭' | '成員' | '物品' | '待買' | '明細' | '位置' | '帳目' | '商店' | '車輛' | '計劃' | '地點' | '名稱';
export interface SensitiveName { name: string; kind: AliasKind }

/**
 * 代號對照表：存在裝置的加密區（diag.aliases），內容是「加鹽雜湊 → 代號」，**不存名稱本身**；鹽值不送出。
 * 同一個名稱在這台裝置上代號固定。
 */
export interface AliasState { v: 1; salt: string; map: Record<string, string>; next: Partial<Record<AliasKind, number>> }

export const newAliasState = (salt: string): AliasState => ({ v: 1, salt, map: {}, next: {} });

export function normalizeAliasState(raw: unknown, salt: () => string): AliasState {
  const r = raw as AliasState | null;
  if (!r || r.v !== 1 || typeof r.salt !== 'string' || r.salt.length < 16 || typeof r.map !== 'object' || !r.map) return newAliasState(salt());
  return { v: 1, salt: r.salt, map: { ...r.map }, next: { ...(r.next ?? {}) } };
}

/** 名稱的加鹽雜湊（NFKC、去頭尾空白、英文小寫後再算） */
export function aliasHash(salt: string, kind: AliasKind, name: string): string {
  const n = name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  return bytesToHex(sha256(utf8ToBytes(`${salt}\u0000${kind}\u0000${n}`))).slice(0, 32);
}

/** 取得（必要時配發）代號；changed 表示對照表有新增，需要寫回 */
export function aliasFor(state: AliasState, kind: AliasKind, name: string): { alias: string; changed: boolean } {
  const h = aliasHash(state.salt, kind, name);
  const hit = state.map[h];
  if (hit) return { alias: hit, changed: false };
  const n = (state.next[kind] ?? 0) + 1;
  state.next[kind] = n;
  const alias = `${kind}#${n}`;
  state.map[h] = alias;
  return { alias, changed: true };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 名稱至少 2 個字才換（單一字元會把日誌換得面目全非） */
export const MIN_NAME_LEN = 2;

/** 去重、去掉太短的，長的先換（「衛生紙大包」先於「衛生紙」） */
export function prepareNames(names: SensitiveName[]): SensitiveName[] {
  const seen = new Set<string>();
  const out: SensitiveName[] = [];
  for (const n of names) {
    const name = String(n.name ?? '').trim();
    if ([...name].length < MIN_NAME_LEN || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, kind: n.kind });
  }
  return out.sort((a, b) => b.name.length - a.name.length);
}

/** 名稱換代號（names 先經 prepareNames）；回傳是否有新代號 */
export function replaceNames(s: string, names: SensitiveName[], aliases: AliasState): { text: string; changed: boolean } {
  let changed = false;
  let text = s;
  for (const n of names) {
    if (!text.toLowerCase().includes(n.name.toLowerCase())) continue;
    const r = aliasFor(aliases, n.kind, n.name);
    changed ||= r.changed;
    text = text.replace(new RegExp(escapeRe(n.name), 'gi'), r.alias);
  }
  return { text, changed };
}

/** 名稱以外的模糊化（Apps Script 版 feedback/Code.js 的 scrub 與這裡同步） */
export function scrub(input: unknown): string {
  let s = typeof input === 'string' ? input : redact(input);
  s = stripUrls(s);
  s = redact(s);
  s = scrubIds(s);
  return scrubNetPath(s);
}

function scrubIds(s: string): string {
  return s.replace(UUID_RE, (_m, a: string) => `${a}…`).replace(HEXID_RE, (_m, a: string) => `${a}…`);
}
function scrubNetPath(s: string): string {
  let out = s
    .replace(IPV4_RE, (m) => (m.split('.').every((x) => Number(x) <= 255) ? (isPrivateHost(m) ? '家用網路' : '[IP]') : m))
    .replace(IPV6_RE, (_m, pre: string, ip: string) => `${pre}${isPrivateHost(ip) ? '家用網路' : '[IP]'}`)
    .replace(COORD_RE, '[座標]');
  for (const re of PATH_RULES) out = out.replace(re, '~');
  return out;
}

/**
 * 完整模糊化（日誌寫入時與組裝回報時各一次）：
 * 網址只留主機 → redact() → 名稱換代號 → UUID 截斷 → IP／座標 → 檔案路徑
 */
export function obfuscate(input: unknown, ctx: { names?: SensitiveName[]; aliases?: AliasState } = {}): { text: string; changed: boolean } {
  let s = typeof input === 'string' ? input : redact(input);
  s = stripUrls(s);
  s = redact(s);
  let changed = false;
  if (ctx.names?.length && ctx.aliases) {
    const r = replaceNames(s, ctx.names, ctx.aliases);
    s = r.text;
    changed = r.changed;
  }
  s = scrubIds(s);
  return { text: scrubNetPath(s), changed };
}

// ── 4. 要換代號的名稱（從本機資料收集） ─────────────────────

/** 各資料表要換代號的文字欄位與代號種類 */
// text：家庭訊息（issue 104-A）全家對話的文字；私訊只有封裝，本來就沒有明文
const NAME_FIELDS = ['name', 'displayName', 'title', 'description', 'note', 'notes', 'freeText', 'text', 'store', 'storeName', 'merchant', 'plate', 'address', 'rawName', 'originalName', 'nickname', 'memo', 'label', 'model', 'brand', 'serialNumber'];
const KIND_OF: Record<string, AliasKind> = {
  household: '家庭', member: '成員',
  item: '物品', batch: '物品', asset: '物品', assetEvent: '物品', productAlias: '物品', itemBarcode: '物品', document: '物品', schedule: '物品', serviceItem: '物品',
  shopping: '待買', purchaseLine: '明細', purchase: '商店', invoice: '商店',
  location: '位置',
  transaction: '物品', ledgerEntry: '帳目', budget: '帳目', savingsGoal: '帳目', savingsDeposit: '帳目', recurringBill: '帳目', billPayment: '帳目',
  vehicle: '車輛', vehicleRecord: '車輛', vehicleBooking: '車輛', bookingNote: '車輛', vehiclePolicy: '車輛',
  planEvent: '計劃', planException: '計劃', anniversary: '計劃', poll: '計劃', dish: '計劃', mealRound: '計劃',
  circleListing: '物品',
};
/** 只有 id、金鑰或系統資料的表不收（金鑰另由 redact 處理） */
const SKIP_ENTITIES = new Set(['keyring', 'householdKeyGrant', 'householdRotation', 'personalKeyGrant', 'personalKeyProof', 'keyShare', 'keyShareGrant', 'deviceClaim', 'deviceRevoke', 'module', 'notificationState', 'planCompletion', 'vehicleClaim']);

/**
 * 從本機資料收集名稱：家庭名稱、成員稱呼、物品／待買／採購明細、位置、帳目說明、商店、車輛名稱與車牌、計劃標題…
 * 刪除的資料也收（日誌裡可能還有）；個人帳要由呼叫端解開後另外傳進 extra。
 */
export function collectNames(entities: Record<string, Record<string, Record<string, unknown>>>, extra: SensitiveName[] = []): SensitiveName[] {
  const out: SensitiveName[] = [...extra];
  for (const [entity, rows] of Object.entries(entities ?? {})) {
    if (SKIP_ENTITIES.has(entity)) continue;
    const kind = KIND_OF[entity] ?? '名稱';
    for (const row of Object.values(rows ?? {})) {
      for (const f of NAME_FIELDS) {
        const v = row?.[f];
        if (typeof v === 'string' && v.trim()) out.push({ name: v, kind: f === 'store' || f === 'storeName' || f === 'merchant' ? '商店' : kind });
      }
    }
  }
  return prepareNames(out);
}

// ── 5. 回報內容 ─────────────────────────────────────────

export const FEEDBACK_MAX_BYTES = 20 * 1024;
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 1024 * 1024;
export const FEEDBACK_DAILY_LIMIT = 5;
export const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReportSectionId = 'description' | 'steps' | 'env' | `log-${DiagCat}`;
export interface ReportSection { id: ReportSectionId; title: string; body: string; lines?: string[] }

export interface ReportInput {
  description: string;
  steps?: string;
  env: { appVersion: string; os: string; osVersion?: string | number | null; model?: string | null; screen?: string | null };
  logs?: DiagEntry[];
  includeLogs?: boolean;
}

export const utf8Bytes = (s: string) => utf8ToBytes(s).length;

const logLine = (e: DiagEntry) => `${e.at.slice(5, 19).replace('T', ' ')} ${e.level === 'error' ? 'E' : e.level === 'warn' ? 'W' : 'I'} ${e.msg}`;

/** 分段（每段都可在預覽刪掉）：描述、重現步驟、環境、日誌依類別 */
export function reportSections(input: ReportInput, ctx: { names?: SensitiveName[]; aliases?: AliasState } = {}): ReportSection[] {
  const ob = (s: string) => obfuscate(s, ctx).text;
  const out: ReportSection[] = [{ id: 'description', title: '發生什麼事', body: ob(input.description.trim()) }];
  if (input.steps?.trim()) out.push({ id: 'steps', title: '怎麼重現', body: ob(input.steps.trim()) });
  const e = input.env;
  const env = [`App 版本：${e.appVersion}`, `系統：${e.os}${e.osVersion ? ` ${e.osVersion}` : ''}`, e.model ? `機型：${e.model}` : null, e.screen ? `目前畫面：${sanitizeRoute(e.screen)}` : null].filter(Boolean).join('\n');
  out.push({ id: 'env', title: '環境', body: ob(env) });
  if (input.includeLogs !== false) {
    for (const cat of DIAG_CATS) {
      const lines = (input.logs ?? []).filter((x) => x.cat === cat).map((x) => ob(logLine(x)));
      if (lines.length) out.push({ id: `log-${cat}`, title: `日誌：${DIAG_CAT_LABEL[cat]}（${lines.length} 筆）`, body: lines.join('\n'), lines });
    }
  }
  return out;
}

/**
 * 組裝要送出的文字：略過使用者刪掉的段落，再模糊化一次，超過 20 KB 從最舊的日誌截掉。
 */
export function renderReport(sections: ReportSection[], ctx: { names?: SensitiveName[]; aliases?: AliasState; removed?: Iterable<string>; maxBytes?: number } = {}): string {
  const removed = new Set(ctx.removed ?? []);
  const max = ctx.maxBytes ?? FEEDBACK_MAX_BYTES;
  const kept = sections.filter((s) => !removed.has(s.id)).map((s) => ({ ...s, lines: s.lines ? [...s.lines] : undefined }));
  const build = () => kept.map((s) => `## ${s.title}\n${s.lines ? s.lines.join('\n') : s.body}`).join('\n\n');
  let text = obfuscate(build(), ctx).text;
  // 超過上限：輪流從各類日誌最舊的一筆截掉（錯誤與警告最後才截）
  const order = [...kept].filter((s) => s.lines).sort((a, b) => (a.id === 'log-error' ? 1 : b.id === 'log-error' ? -1 : 0));
  while (utf8Bytes(text) > max) {
    const s = order.find((x) => x.lines!.length > 0);
    if (!s) break;
    const drop = Math.max(1, Math.ceil(s.lines!.length / 10));
    s.lines!.splice(0, drop);
    text = obfuscate(build(), ctx).text;
  }
  if (utf8Bytes(text) > max) {
    while (utf8Bytes(text) > max - 30) text = text.slice(0, Math.floor(text.length * 0.9));
    text += '\n…（超過 20 KB，已截斷）';
  }
  return text;
}

/** 回報標題：描述第一行（模糊化後最多 60 字） */
export function reportTitle(description: string, ctx: { names?: SensitiveName[]; aliases?: AliasState } = {}): string {
  const first = obfuscate(description.trim().split('\n')[0] ?? '', ctx).text.trim();
  return `[回報] ${[...first].slice(0, 60).join('') || '問題回報'}`;
}

// ── 6. 限流與送出 ────────────────────────────────────────

/** 每台裝置 24 小時內最多 5 次（sent＝這台送出的時間） */
export function feedbackQuota(sent: number[], now: number, limit = FEEDBACK_DAILY_LIMIT, windowMs = FEEDBACK_WINDOW_MS): { ok: boolean; remaining: number; resetAt: number | null; recent: number[] } {
  const recent = sent.filter((t) => Number.isFinite(t) && now - t < windowMs && t <= now + 60_000).sort((a, b) => a - b);
  const remaining = Math.max(0, limit - recent.length);
  return { ok: remaining > 0, remaining, resetAt: remaining > 0 ? null : recent[recent.length - limit] + windowMs, recent };
}

/** 送給 Apps Script 的 client：SHA-256(隨機回報 id)，與同步用的裝置 id 無關 */
export const feedbackClient = (reportId: string) => bytesToHex(sha256(utf8ToBytes(`lairen-feedback:${reportId}`)));

export interface FeedbackPayload {
  v: 1;
  client: string;
  title: string;
  body: string;
  appVersion: string;
  key?: string;
  screenshot?: { mime: 'image/jpeg' | 'image/png'; data: string };
}

/** 估算 base64 解碼後的位元組數 */
export const base64Bytes = (b64: string) => Math.floor((trimTrailing(b64, '=').length * 3) / 4);

/** 送出前檢查（Apps Script 端也會檢查一次） */
export function feedbackPayloadProblem(p: FeedbackPayload): string | null {
  if (p.v !== 1) return '格式版本不正確';
  if (!/^[0-9a-f]{64}$/.test(p.client)) return '回報 id 不正確';
  if (!p.body.trim()) return '請描述發生什麼事';
  if (utf8Bytes(p.body) > FEEDBACK_MAX_BYTES) return '內容超過 20 KB';
  if (utf8Bytes(p.title) > 300) return '標題太長';
  if (p.screenshot) {
    if (p.screenshot.mime !== 'image/jpeg' && p.screenshot.mime !== 'image/png') return '截圖格式只接受 JPEG 或 PNG';
    if (base64Bytes(p.screenshot.data) > FEEDBACK_SCREENSHOT_MAX_BYTES) return '截圖超過 1 MB';
  }
  return null;
}

/** 回報狀態（公開 JSON，見 docs/feedback.md）：{ "issues": { "123": { "state": "open" | "fixed", "version": "1.0.3" } } } */
export type FeedbackState = 'open' | 'fixed' | 'closed';
export function feedbackStatusOf(json: unknown, issue: number): { state: FeedbackState; version?: string } | null {
  const v = (json as { issues?: Record<string, { state?: string; version?: string }> } | null)?.issues?.[String(issue)];
  if (!v || !['open', 'fixed', 'closed'].includes(String(v.state))) return null;
  return { state: v.state as FeedbackState, ...(typeof v.version === 'string' ? { version: v.version } : {}) };
}
export const FEEDBACK_STATE_LABEL: Record<FeedbackState, string> = { open: '處理中', fixed: '已修好', closed: '已結案' };

// ── 7. 日誌訊息格式（App 端的 sync／fetch／app 類別） ─────────

export const formatDuration = (ms: number) => (ms < 1000 ? `${Math.max(0, Math.round(ms))}ms` : `${(ms / 1000).toFixed(1)}s`);

/** 同步事件：只記管道、筆數、耗時、HTTP 狀態與主機（不記網址路徑、權杖、內容） */
export function syncDiagMessage(e: { phase: 'start' | 'done' | 'fail'; kind: 'relay' | 'gdrive' | string; url?: string; pulled?: number; pushed?: number; photos?: number; status?: number; ms?: number }): string {
  const channel = e.kind === 'relay' ? '中繼' : e.kind === 'gdrive' ? '雲端硬碟' : '其他';
  if (e.phase === 'start') return `同步開始・${channel}`;
  const dur = formatDuration(e.ms ?? 0);
  if (e.phase === 'done') return `同步完成・${channel}・拉 ${e.pulled ?? 0} 推 ${e.pushed ?? 0}${e.photos ? `・照片 ${e.photos}` : ''}・${dur}`;
  let host = e.kind === 'gdrive' ? 'www.googleapis.com' : '未知主機';
  if (e.url) { try { host = hostLabel(new URL(e.url).hostname.replace(/^\[|\]$/g, '')); } catch { /* 留預設 */ } }
  return `同步失敗・${channel}・${e.status ? `HTTP ${e.status}` : '連線失敗'}・${host}・${dur}`;
}

/** 外部資料請求：來源、狀態（fresh／cached／error http-503…）、耗時（不記回應內容） */
export function fetchDiagMessage(e: { source: string; status: string; error?: string; ms: number }): string {
  return `外部資料 ${e.source}：${e.status}${e.error ? ` ${e.error}` : ''}・${formatDuration(e.ms)}`;
}
