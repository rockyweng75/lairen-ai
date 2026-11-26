import {
  DIAG_MSG_MAX, isoSecond, newAliasState, normalizeAliasState, normalizeDiag, obfuscate, pruneDiag,
  type AliasState, type DiagCat, type DiagEntry, type DiagLevel, type SensitiveName,
} from '@home/shared';
import { onErrorCaptured } from './errorLog';

/**
 * 診斷日誌（#86）：回報問題時附上，只存在這台裝置。
 * - 每筆四個欄位 at／level／cat／msg；**寫入時就模糊化**（網址只留主機 → redact → 名稱換代號 → UUID 截斷 → IP／座標 → 路徑）
 * - 環狀：最近 300 筆且 2 天內；存在加密區 `diag.log`（不論安全等級一律加密），代號對照表 `diag.aliases`（加鹽雜湊 → 代號）
 * - 不寫變更紀錄、不同步、不自動上傳；寫入合併 2 秒一次，進背景時立即寫入
 * - 加密區還沒準備好（開 App 中、「加強」等級還沒解鎖）時先放記憶體，attachDiagStorage 後再合併寫入
 */
export const DIAG_LOG_KEY = 'diag.log';
export const DIAG_ALIAS_KEY = 'diag.aliases';
export const DIAG_FLUSH_MS = 2000;

export interface DiagStorage {
  read<T>(key: string): Promise<T | null>;
  write(key: string, value: unknown): Promise<void>;
}

let entries: DiagEntry[] = [];
let aliases: AliasState | null = null;
let aliasDirty = false;
let storage: DiagStorage | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let nameSource: (() => SensitiveName[]) | null = null;
let names: SensitiveName[] | null = null;
let now = () => Date.now();
const listeners = new Set<() => void>();

const randomSalt = () => {
  const b = new Uint8Array(24);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};
const aliasState = () => (aliases ??= newAliasState(randomSalt()));

/** 名稱來源（session 資料變動時重設；實際收集延到下一次寫日誌或組裝回報） */
export function setDiagNameSource(fn: (() => SensitiveName[]) | null): void {
  nameSource = fn;
  names = null;
}
function currentNames(): SensitiveName[] {
  if (names) return names;
  try {
    names = nameSource ? nameSource() : [];
  } catch {
    names = [];
  }
  return names;
}

/** 模糊化用的名稱與代號表（組裝回報時再跑一次） */
export function diagContext(): { names: SensitiveName[]; aliases: AliasState } {
  return { names: currentNames(), aliases: aliasState() };
}

/** 寫一筆（已模糊化才存） */
export function diag(cat: DiagCat, level: DiagLevel, msg: unknown): DiagEntry {
  const ctx = diagContext();
  const r = obfuscate(msg, ctx);
  if (r.changed) aliasDirty = true;
  const e: DiagEntry = { at: isoSecond(now()), level, cat, msg: [...r.text].slice(0, DIAG_MSG_MAX).join('') };
  entries.push(e);
  entries = pruneDiag(entries, now());
  listeners.forEach((l) => l());
  schedule();
  return e;
}

function schedule() {
  if (!storage || timer) return;
  timer = setTimeout(() => { timer = null; void flushDiag(); }, DIAG_FLUSH_MS);
}

/** 立即寫入加密區（進背景時呼叫） */
export async function flushDiag(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  const s = storage;
  if (!s) return;
  try {
    await s.write(DIAG_LOG_KEY, pruneDiag(entries, now()));
    if (aliasDirty && aliases) {
      aliasDirty = false;
      await s.write(DIAG_ALIAS_KEY, aliases);
    }
  } catch {
    /* 加密區暫時寫不進去：下次再試 */
  }
}

/** 加密區準備好後接上：讀回之前的日誌與代號表，和記憶體裡的合併 */
export async function attachDiagStorage(s: DiagStorage): Promise<void> {
  const [saved, savedAliases] = await Promise.all([
    s.read<unknown>(DIAG_LOG_KEY).catch(() => null),
    s.read<unknown>(DIAG_ALIAS_KEY).catch(() => null),
  ]);
  const stored = normalizeAliasState(savedAliases, randomSalt);
  if (savedAliases) {
    aliases = stored;
  } else {
    aliases = aliases ?? stored;
    aliasDirty = true;
  }
  const merged = [...normalizeDiag(saved), ...entries].sort((a, b) => a.at.localeCompare(b.at));
  entries = pruneDiag(merged, now());
  storage = s;
  listeners.forEach((l) => l());
  await flushDiag();
}

export const diagEntries = (): DiagEntry[] => pruneDiag(entries, now());

/** 清除日誌（代號對照表保留，同一名稱之後代號不變） */
export async function clearDiag(): Promise<void> {
  entries = [];
  listeners.forEach((l) => l());
  if (storage) await storage.write(DIAG_LOG_KEY, []).catch(() => undefined);
}

export function subscribeDiag(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

// error／warn（console、未捕捉例外、Promise rejection、error boundary）都經過 errorLog
onErrorCaptured((e) => { diag('error', e.level, e.text); });

/** 測試用：重設狀態、換時鐘 */
export function __resetDiag(opts: { now?: () => number } = {}): void {
  if (timer) clearTimeout(timer);
  timer = null;
  entries = [];
  aliases = null;
  aliasDirty = false;
  storage = null;
  nameSource = null;
  names = null;
  now = opts.now ?? (() => Date.now());
}
