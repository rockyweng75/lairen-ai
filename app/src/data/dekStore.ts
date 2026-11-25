import type { SecurityLevel, VaultMeta } from './vaultCore';

/**
 * 資料加密金鑰（DEK）的保存方式（#57「加強」等級，#59 共用）：
 * - 標準：`vault.dek`（SecureStore，Keystore 包裝，不需驗證）
 * - 加強：`vault.dek.auth`（SecureStore requireAuthentication：Keystore 金鑰要通過生物辨識才能用；
 *   新增或刪除指紋／臉部時 Android 讓金鑰失效，讀到 null）
 * DEK 位元組不變，切換只換保存位置，不用重新加密任何資料。
 *
 * 切換（可中斷重試、不遺失）：meta.pendingLevel＝目標 → 讀出 DEK → 寫到目標位置 → 讀回比對 →
 * meta.level＝目標、清掉 pendingLevel → 最後才刪舊位置。中斷時兩個位置至少一個有完整 DEK。
 */
export const DEK_ITEM = 'vault.dek';
export const DEK_AUTH_ITEM = 'vault.dek.auth';

export interface DekBackend {
  get(key: string, auth: boolean): Promise<string | null>;
  set(key: string, value: string, auth: boolean): Promise<void>;
  remove(key: string): Promise<void>;
}

/** 加強等級的金鑰不見了（生物辨識變更讓 Keystore 金鑰失效）：不能默默產生新金鑰 */
export class DekLostError extends Error {
  constructor() {
    super('指紋或臉部辨識有變更，這台裝置的加密金鑰已失效');
    this.name = 'DekLostError';
  }
}

export const isAuthLevel = (level: SecurityLevel | undefined) => level === 'enhanced' || level === 'highest';
const itemOf = (level: SecurityLevel) => (isAuthLevel(level) ? DEK_AUTH_ITEM : DEK_ITEM);

export function makeDekStore(backend: DekBackend, meta: { read(): Promise<VaultMeta>; update(p: Partial<VaultMeta>): Promise<VaultMeta> }, create: () => string) {
  const read = async (level: SecurityLevel) => backend.get(itemOf(level), isAuthLevel(level));

  /** 寫到目標位置並讀回比對 */
  const put = async (level: SecurityLevel, raw: string) => {
    await backend.set(itemOf(level), raw, isAuthLevel(level));
    if ((await read(level)) !== raw) throw new Error('加密金鑰寫入失敗');
  };

  /** 完成中斷的切換：DEK 已在手上 */
  const finish = async (raw: string, m: VaultMeta) => {
    const target = m.pendingLevel!;
    const from = m.level;
    if (itemOf(target) !== itemOf(from)) await put(target, raw);
    await meta.update({ level: target, pendingLevel: undefined });
    if (itemOf(target) !== itemOf(from)) await backend.remove(itemOf(from));
  };

  /** 切換完成後舊位置若還在（刪除那一步中斷），補刪；加強等級絕不留不需驗證的副本 */
  const tidy = async (level: SecurityLevel) => {
    if (isAuthLevel(level)) {
      if ((await backend.get(DEK_ITEM, false).catch(() => null)) !== null) await backend.remove(DEK_ITEM).catch(() => undefined);
    } else await backend.remove(DEK_AUTH_ITEM).catch(() => undefined);
  };

  return {
    /**
     * 取得 DEK（加強等級會跳生物辨識）。沒有就建立（只限從未建立過、而且不是加強等級）。
     * 有未完成的切換時先完成它。
     */
    async load(): Promise<string> {
      const m = await meta.read();
      // 先讀目前等級的位置；切換中斷時另一個位置可能才有
      let raw = await read(m.level);
      if (raw === null && m.pendingLevel && itemOf(m.pendingLevel) !== itemOf(m.level)) raw = await read(m.pendingLevel);
      if (raw === null && isAuthLevel(m.level)) {
        // 加強→標準中斷且舊位置已刪不會發生（最後才刪）；這裡是金鑰失效
        const plain = await backend.get(DEK_ITEM, false);
        if (plain !== null) raw = plain;
        else throw new DekLostError();
      }
      if (raw === null) {
        // 標準等級讀不到（第一次、重設手機或還原備份）：照 #56 行為建立新金鑰，解不開的舊資料當作沒有
        raw = create();
        await put(m.level, raw);
        await meta.update({ hasDek: true });
        return raw;
      }
      if (!m.hasDek) await meta.update({ hasDek: true });
      if (m.pendingLevel) await finish(raw, m);
      else await tidy(m.level);
      return raw;
    },

    /** 切換保存方式（標準 ↔ 加強）；raw 是目前手上的 DEK */
    async switchTo(level: SecurityLevel, raw: string): Promise<void> {
      const m = await meta.read();
      if (itemOf(level) === itemOf(m.level) && !m.pendingLevel) return;
      await meta.update({ pendingLevel: level });
      await finish(raw, { ...m, pendingLevel: level });
    },

    /** 金鑰失效後重設：刪掉兩個位置、回到標準等級、建立新 DEK（舊資料解不開，當作沒有） */
    async reset(): Promise<string> {
      await backend.remove(DEK_AUTH_ITEM).catch(() => undefined);
      await backend.remove(DEK_ITEM).catch(() => undefined);
      await meta.update({ level: 'standard', pendingLevel: undefined, appLock: undefined });
      const raw = create();
      await put('standard', raw);
      await meta.update({ hasDek: true });
      return raw;
    },
  };
}
