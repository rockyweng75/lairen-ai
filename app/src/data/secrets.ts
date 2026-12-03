import type { SyncConfig } from '@home/shared';
import { convertKv, type DataMode } from './dataCrypto';
import { opStore } from './opstore';
import { persist, plainKv } from './persist';
import { secure } from './secure';
import { BYOK_KEYS, isSecretKey } from './secretKeys';
import { canUseAuthLevel, getCipher, platform, readMeta, resetDek, setDekProtection, updateMeta } from './vault';
import type { AppLockSettings, LockTimeout, ModuleLockSettings, SecurityLevel } from './vaultCore';
import { isAuthLevel } from './dekStore';
import { hardwareIdentityLost, identitySupport, readStoredIdentity, type IdentitySupport } from './identity';

export { BYOK_KEYS, isSecretKey, SECRET_EXACT, SECRET_PREFIXES } from './secretKeys';
export type { AppLockSettings, LockTimeout, ModuleLockSettings, SecurityLevel } from './vaultCore';
export { DekLostError } from './dekStore';

/**
 * 機密區（#56）：所有機密的讀寫集中在這裡（其他模組不得用 persist 讀寫機密鍵名，persist 會丟錯）。
 * 機密：裝置私鑰、household.<id>（家庭金鑰環、同步權杖、個人帳金鑰環、配對碼）、ai.online、life.keys、gdrive.auth、購買憑證。
 * 安全等級：「基本」「標準」（#56）、「加強」（#57，資料加密金鑰綁生物辨識，只限手機）、
 * 「最高」（#59，加強＋裝置身分金鑰在安全晶片內，家庭金鑰與個人帳金鑰改用 v3 封裝）。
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
  /** 手機有設定生物辨識（能選「加強」、能開 App 鎖） */
  biometric: boolean;
  appLock: AppLockSettings | null;
  /** 資料加密金鑰保存方式切換還沒完成 */
  pendingLevel: SecurityLevel | null;
  /** 安全晶片（#59 最高等級） */
  identity: IdentitySupport;
  /** 這台有硬體身分金鑰，但晶片內的金鑰不見了（重設手機、清除資料） */
  identityLost: boolean;
  /** 這台目前的身分金鑰：hardware＝安全晶片、software＝軟體、null＝沒有 */
  identityKind: 'hardware' | 'software' | null;
}

export async function getSecurityState(): Promise<SecurityState> {
  const m = await readMeta();
  const c = await getCipher().catch(() => null);
  return {
    level: m.level, dataMode: m.dataMode, done: m.done, platform, weak: c ? c.weak : '無法開啟加密金鑰', rememberByok: m.rememberByok === true,
    biometric: await canUseAuthLevel(), appLock: m.appLock ?? null, pendingLevel: m.pendingLevel ?? null,
    identity: identitySupport(), identityLost: await hardwareIdentityLost().catch(() => false), identityKind: (await readStoredIdentity())?.kind ?? null,
  };
}

export const LEVEL_INFO: Record<SecurityLevel, { label: string; summary: string; cost: string; available: boolean; irreversible: string }> = {
  basic: {
    label: '基本',
    summary: '資料快取不加密，金鑰與權杖仍加密保存。只限手機、使用家裡的伺服器或未設定同步。',
    cost: '手機被拿走或被備份工具讀取時，物品、帳目等資料可以直接看到；金鑰與權杖仍受保護。',
    available: true,
    irreversible: '切換期間已被備份工具或他人讀取的資料無法收回。',
  },
  standard: {
    label: '標準（建議）',
    summary: '資料與金鑰都用這台手機的加密金鑰保護（Android Keystore），不可匯出、不跟備份。',
    cost: '手機壞掉或重設後，本機資料解不開；要靠家人裝置重新同步，或用「加密匯出家庭金鑰」還原。',
    available: true,
    irreversible: '手機重設或壞掉時，這台的本機資料無法解開。',
  },
  enhanced: {
    label: '加強',
    summary: '標準＋資料加密金鑰綁定生物辨識：每次開 App 都要指紋或臉部解鎖才讀得到資料。',
    cost: '新增或刪除指紋／臉部、關閉螢幕鎖後金鑰失效，本機資料解不開；要用「加密匯出家庭金鑰」的備份碼或家人的邀請重新加入。開啟前請先做加密匯出。',
    available: true,
    irreversible: '新增或刪除指紋／臉部、關閉螢幕鎖後，這台的本機資料無法解開。',
  },
  highest: {
    label: '最高',
    summary: '加強＋裝置身分金鑰在安全晶片內產生與運算（私鑰永不離開晶片）。之後家人換家庭金鑰、轉交個人帳金鑰時，要這台的安全晶片才解得開。',
    cost: '會產生新的身分金鑰並通知家人（等同重新配對一次）；需要 Android 12 以上、有硬體金鑰庫的手機；其餘同「加強」。',
    available: true,
    irreversible: '手機重設、清除資料或安全晶片的金鑰失效後，之後寄給這台的金鑰都解不開，要用備份碼或家人的邀請重新加入；新增或刪除指紋／臉部時本機資料解不開。',
  },
};

/** 由低到高；往下切需要先驗證 App 鎖（#59） */
export const LEVEL_RANK: Record<SecurityLevel, number> = { basic: 0, standard: 1, enhanced: 2, highest: 3 };
export const isDowngrade = (from: SecurityLevel, to: SecurityLevel) => LEVEL_RANK[to] < LEVEL_RANK[from];

/** 這台裝置能不能選這個等級；不能時回傳原因 */
export function levelProblem(level: SecurityLevel, ctx: { platform: 'web' | 'native'; sync: SyncConfig['kind'] | null; biometric?: boolean; identity?: IdentitySupport; household?: boolean; selfHost?: boolean }): string | null {
  if (!LEVEL_INFO[level].available) return '之後開放';
  if (ctx.platform === 'web' && level !== 'standard') return '網頁版只能使用「標準」';
  if (level === 'highest' && ctx.identity && !ctx.identity.supported) return ctx.identity.reason ?? '這支手機不能使用「最高」';
  if (level === 'highest' && ctx.household === false) return '加入家庭後才能選';
  if (isAuthLevel(level) && ctx.biometric === false) return '這支手機還沒設定指紋或臉部辨識';
  if (level === 'basic' && ctx.sync === 'gdrive') return '使用 Google 雲端硬碟同步時不能選「基本」';
  if (level === 'basic' && ctx.sync === 'relay' && ctx.selfHost === false) return '同步網址是家裡的私有網段（或標記為自架）才能選「基本」';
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

/** 「最高」等級的身分金鑰（由工作階段提供：在安全晶片內產生、發布身分紀錄；降級時刪除） */
export interface IdentityHooks {
  publish(): Promise<void>;
  unpublish(): Promise<void>;
}

/**
 * 切換安全等級：
 * - 資料模式（基本＝不加密，其餘加密）：先改寫入模式，再就地轉換既有資料（可中斷）
 * - 資料加密金鑰保存方式（標準 ↔ 加強／最高）：DEK 不變、換保存位置，寫入後讀回確認（可中斷，下次開 App 完成）
 * - 最高（#59）：先在安全晶片產生身分金鑰並發布（失敗就不動任何設定），再照加強的流程；離開最高時最後才刪身分金鑰
 * 往加強／最高：先確保資料都已加密再綁生物辨識；離開：先把金鑰搬回標準再改資料模式。
 * 往下切的 App 鎖驗證由畫面先做（isDowngrade）。
 */
export async function setSecurityLevel(level: SecurityLevel, ctx: { sync: SyncConfig['kind'] | null; identity?: IdentityHooks; selfHost?: boolean }, onProgress?: (text: string) => void) {
  const problem = levelProblem(level, {
    platform, sync: ctx.sync, selfHost: ctx.selfHost,
    biometric: isAuthLevel(level) ? await canUseAuthLevel() : undefined,
    identity: level === 'highest' ? identitySupport() : undefined,
    household: level === 'highest' ? !!ctx.identity : undefined,
  });
  if (problem) throw new Error(problem);
  const m = await readMeta();
  if (level === 'highest' && (m.level !== 'highest' || (await hardwareIdentityLost()) || (await readStoredIdentity())?.kind !== 'hardware')) {
    onProgress?.('在安全晶片產生身分金鑰');
    await ctx.identity!.publish();
  }
  if (isAuthLevel(m.level) && !isAuthLevel(level)) {
    onProgress?.('把加密金鑰改回不需生物辨識');
    await setDekProtection('standard');
  }
  const dataMode = dataModeOf(level);
  const cur = await readMeta();
  if (cur.dataMode !== dataMode || !isAuthLevel(level)) await updateMeta({ ...(isAuthLevel(level) ? {} : { level }), dataMode, done: cur.done && cur.dataMode === dataMode });
  if (converting) await converting.catch(() => null);
  const r = await convertData(onProgress);
  if (isAuthLevel(level)) {
    onProgress?.('請用指紋或臉部確認');
    await setDekProtection(level);
    // 加強 ↔ 最高：金鑰保存位置相同，只改等級
    if ((await readMeta()).level !== level) await updateMeta({ level });
    // 加強、最高一律「開 App 時」鎖定
    const lock = (await readMeta()).appLock;
    await updateMeta({ appLock: { mode: 'app', timeoutMin: lock?.timeoutMin ?? 5 } });
  }
  if (m.level === 'highest' && level !== 'highest' && ctx.identity) {
    onProgress?.('刪除身分金鑰');
    await ctx.identity.unpublish().catch(() => undefined);
  }
  return r;
}

/** App 鎖設定（null＝關閉）；加強等級不能關、也不能改成「只在敏感畫面」 */
export async function setAppLock(lock: AppLockSettings | null): Promise<void> {
  const m = await readMeta();
  if (isAuthLevel(m.level) && (!lock || lock.mode !== 'app')) throw new Error('「加強」「最高」等級每次開 App 都要解鎖，請先改回「標準」');
  await updateMeta({ appLock: lock ?? undefined });
}
export const readAppLock = async () => (await readMeta()).appLock ?? null;

/** 模組上鎖（#94，null＝都不鎖）；只存在這台裝置 */
export async function setModuleLock(lock: ModuleLockSettings | null): Promise<void> {
  await updateMeta({ moduleLock: lock && lock.modules.length ? lock : undefined });
}
export const readModuleLock = async () => (await readMeta().catch(() => null))?.moduleLock ?? null;

/** 解鎖有效時間：App 鎖與模組上鎖共用，兩邊一起改 */
export async function setLockTimeout(timeoutMin: LockTimeout): Promise<void> {
  const m = await readMeta();
  await updateMeta({
    ...(m.appLock ? { appLock: { ...m.appLock, timeoutMin } } : {}),
    ...(m.moduleLock ? { moduleLock: { ...m.moduleLock, timeoutMin } } : {}),
  });
}
export const readLevel = async () => (await readMeta()).level;

/** 加強等級金鑰失效後重設：回到標準、建立新的資料加密金鑰（舊資料與機密解不開，當作沒有） */
export async function resetAfterDekLost(): Promise<void> {
  await resetDek();
  await updateMeta({ done: false });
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
  // #93 家人分享給這台的金鑰也刪掉（收到的只屬於這個家庭）
  await secure.write('keyshare.in', null);
  // #95 這個家庭的親友圈（圈金鑰、唯讀權杖）與圈快取一起刪
  const circles = await secure.read<{ circles: Array<{ id: string; householdId: string }> }>('circles').catch(() => null);
  if (circles?.circles.some((c) => c.householdId === hid)) {
    const gone = circles.circles.filter((c) => c.householdId === hid).map((c) => c.id);
    const left = circles.circles.filter((c) => c.householdId !== hid);
    await secure.write('circles', left.length ? { circles: left } : null);
    const cache = await persist.read<Record<string, unknown>>('circle.cache').catch(() => null);
    if (cache) { for (const id of gone) delete cache[id]; await persist.write('circle.cache', Object.keys(cache).length ? cache : null); }
  }
  await persist.write(`snapshot.${hid}`, null);
  await opStore.clear(hid);
}
