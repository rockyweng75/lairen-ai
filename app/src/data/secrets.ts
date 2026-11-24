import type { SyncConfig } from '@home/shared';
import { convertKv, type DataMode } from './dataCrypto';
import { opStore } from './opstore';
import { persist, plainKv } from './persist';
import { secure } from './secure';
import { BYOK_KEYS, isSecretKey } from './secretKeys';
import { getCipher, platform, readMeta, updateMeta } from './vault';
import type { SecurityLevel } from './vaultCore';

export { BYOK_KEYS, isSecretKey, SECRET_EXACT, SECRET_PREFIXES } from './secretKeys';
export type { SecurityLevel } from './vaultCore';

/**
 * 機密區（#56）：所有機密的讀寫集中在這裡（其他模組不得用 persist 讀寫機密鍵名，persist 會丟錯）。
 * 機密：裝置私鑰、household.<id>（家庭金鑰環、同步權杖、個人帳金鑰環、配對碼）、ai.online、life.keys、gdrive.auth、購買憑證。
 * 安全等級欄位（#59 預留）：只實作「基本」「標準」，「加強」「最高」之後開放。
 */
export const readSecret = <T>(key: string) => secure.read<T>(key);
export const writeSecret = (key: string, value: unknown) => secure.write(key, value);

export interface SecurityState {
  level: SecurityLevel;
  dataMode: DataMode;
  /** 既有資料是否已全部轉換完成 */
  done: boolean;
  platform: 'web' | 'native';
  /** 加密實作較弱的原因（網頁非安全來源等），沒有則為 undefined */
  weak?: string;
  rememberByok: boolean;
}

export async function getSecurityState(): Promise<SecurityState> {
  const m = await readMeta();
  const c = await getCipher().catch(() => null);
  return { level: m.level, dataMode: m.dataMode, done: m.done, platform, weak: c ? c.weak : '無法開啟加密金鑰', rememberByok: m.rememberByok === true };
}

export const LEVEL_INFO: Record<SecurityLevel, { label: string; summary: string; cost: string; available: boolean }> = {
  basic: {
    label: '基本',
    summary: '資料快取不加密，金鑰與權杖仍加密保存。只限手機、使用家裡的伺服器或未設定同步。',
    cost: '手機被拿走或被備份工具讀取時，物品、帳目等資料可以直接看到；金鑰與權杖仍受保護。',
    available: true,
  },
  standard: {
    label: '標準（建議）',
    summary: '資料與金鑰都用這台手機的加密金鑰保護（Android Keystore），不可匯出、不跟備份。',
    cost: '手機壞掉或重設後，本機資料解不開；要靠家人裝置重新同步，或用「加密匯出家庭金鑰」還原。',
    available: true,
  },
  enhanced: { label: '加強', summary: '標準＋解鎖需要生物辨識或裝置 PIN。', cost: '更換指紋／臉部或關閉螢幕鎖後金鑰失效。', available: false },
  highest: { label: '最高', summary: '加強＋裝置身分金鑰在安全晶片內產生與運算。', cost: '需要重新配對，舊手機不能選。', available: false },
};

/** 這台裝置能不能選這個等級；不能時回傳原因 */
export function levelProblem(level: SecurityLevel, ctx: { platform: 'web' | 'native'; sync: SyncConfig['kind'] | null }): string | null {
  if (!LEVEL_INFO[level].available) return '之後開放';
  if (ctx.platform === 'web' && level !== 'standard') return '網頁版只能使用「標準」';
  if (level === 'basic' && ctx.sync === 'gdrive') return '使用 Google 雲端硬碟同步時不能選「基本」';
  return null;
}

const dataModeOf = (level: SecurityLevel): DataMode => (level === 'basic' ? 'plain' : 'encrypted');

let converting: Promise<{ converted: number; failed: number }> | null = null;

/**
 * 把既有資料轉成目前模式（加密 ↔ 不加密）：kv 逐筆 compare-and-swap、變更紀錄每 200 筆一個交易；
 * 中斷後重跑即可，完成才標記 done。機密鍵名不動（舊版明文機密留給 secure 搬進加密區）。
 */
export function convertData(onProgress?: (text: string) => void): Promise<{ converted: number; failed: number }> {
  return (converting ??= (async () => {
    try {
      const m = await readMeta();
      const c = await getCipher();
      const kv = await plainKv();
      const a = await convertKv(kv, c, m.dataMode, { aad: (k) => `d:${k}`, skip: isSecretKey, onProgress: (d, t) => onProgress?.(`本機資料 ${d}/${t}`) });
      const b = await opStore.convert((n) => onProgress?.(`變更紀錄 ${n} 筆`));
      // 轉換期間又切換了模式：保留未完成，下次再轉
      if ((await readMeta()).dataMode === m.dataMode) await updateMeta({ done: true });
      return { converted: a.converted + b.converted, failed: a.failed + b.failed };
    } finally {
      converting = null;
    }
  })());
}

/**
 * 啟動時的遷移（交易式、可中斷重試、不遺失資料）：
 * 1. 取得或建立資料加密金鑰（寫入後讀回確認）
 * 2. 舊版明文機密：逐一複製到加密區 → 讀回確認 → 刪明文（secure 的第一次讀取就會做）
 * 3. 資料尚未轉換完成時繼續轉換（background：不等轉換完成）
 * profile 內的明文金鑰由 profileStore.loadProfile 搬。
 */
export async function prepareSecurity(opts: { background?: boolean; onProgress?: (text: string) => void } = {}): Promise<void> {
  await getCipher();
  const kv = await plainKv();
  for (const k of (await kv.keys?.()) ?? []) if (isSecretKey(k)) await secure.read(k).catch(() => null);
  if ((await readMeta()).done) return;
  // 資料轉換可能要一點時間：開 App 時在背景進行（讀取兩種格式都認，寫入用 compare-and-swap 不會互相蓋掉）
  if (opts.background) void convertData(opts.onProgress).catch(() => null);
  else await convertData(opts.onProgress);
}

/** 切換安全等級（只實作基本／標準）：先改寫入模式，再就地轉換既有資料 */
export async function setSecurityLevel(level: SecurityLevel, ctx: { sync: SyncConfig['kind'] | null }, onProgress?: (text: string) => void) {
  const problem = levelProblem(level, { platform, sync: ctx.sync });
  if (problem) throw new Error(problem);
  const m = await readMeta();
  const dataMode = dataModeOf(level);
  await updateMeta({ level, dataMode, done: m.done && m.dataMode === dataMode });
  if (converting) await converting.catch(() => null);
  return convertData(onProgress);
}

/** 網頁版：自備金鑰記住在這台電腦（預設只存本次工作階段）；切換時把現有金鑰搬到對應的位置 */
export async function setRememberByok(remember: boolean): Promise<void> {
  await updateMeta({ rememberByok: remember });
  for (const k of BYOK_KEYS) {
    const v = await secure.read<unknown>(k);
    if (v !== null) await secure.write(k, v);
  }
}

/** 離開家庭：刪掉這個家庭的機密、快照與變更紀錄（密文一起刪，不留明文） */
export async function clearHouseholdLocal(hid: string): Promise<void> {
  await secure.write(`household.${hid}`, null);
  await persist.write(`snapshot.${hid}`, null);
  await opStore.clear(hid);
}
