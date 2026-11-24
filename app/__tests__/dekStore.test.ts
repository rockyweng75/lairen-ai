import { DEK_AUTH_ITEM, DEK_ITEM, DekLostError, makeDekStore, type DekBackend } from '../src/data/dekStore';
import { metaCache, type VaultMeta } from '../src/data/vaultCore';

/** 模擬 SecureStore：auth 項目讀寫要「驗證」；可模擬生物辨識變更（auth 項目讀到 null）與中途當掉 */
function fakeStore() {
  const items = new Map<string, { v: string; auth: boolean }>();
  let metaRaw: unknown = null;
  const log: string[] = [];
  let crashAt: string | null = null;
  const backend: DekBackend = {
    async get(k, auth) {
      const it = items.get(k);
      if (!it) return null;
      if (it.auth && !auth) throw new Error('需要驗證');
      if (it.auth) log.push('prompt');
      return it.v;
    },
    async set(k, v, auth) {
      if (crashAt === `set:${k}`) throw new Error('當掉');
      items.set(k, { v, auth });
      if (auth) log.push('prompt');
    },
    async remove(k) {
      if (crashAt === `remove:${k}`) throw new Error('當掉');
      items.delete(k);
    },
  };
  const meta = () => metaCache(async () => metaRaw, async (m: VaultMeta) => {
    if (crashAt === 'meta' && m.level !== (metaRaw as VaultMeta | null)?.level) throw new Error('當掉');
    metaRaw = JSON.parse(JSON.stringify(m));
  });
  let n = 0;
  const create = () => `dek-${++n}`;
  return {
    items, log, backend, create,
    get meta() { return metaRaw as VaultMeta; },
    crash(at: string | null) { crashAt = at; },
    /** 重新開 App：meta 快取重讀 */
    open: () => makeDekStore(backend, meta(), create),
    invalidateBiometric() { items.delete(DEK_AUTH_ITEM); },
  };
}

describe('DEK 保存方式（標準 ↔ 加強）', () => {
  it('標準：第一次建立並記下 hasDek；之後讀同一把', async () => {
    const f = fakeStore();
    const raw = await f.open().load();
    expect(raw).toBe('dek-1');
    expect(f.meta).toMatchObject({ level: 'standard', hasDek: true });
    expect(await f.open().load()).toBe('dek-1');
    expect(f.items.get(DEK_ITEM)).toEqual({ v: 'dek-1', auth: false });
  });

  it('切到加強：DEK 不變、搬到需要驗證的位置、刪掉舊位置；開 App 要驗證；再切回標準', async () => {
    const f = fakeStore();
    const s = f.open();
    const raw = await s.load();
    await s.switchTo('enhanced', raw);
    expect(f.meta.level).toBe('enhanced');
    expect(f.meta.pendingLevel).toBeUndefined();
    expect(f.items.has(DEK_ITEM)).toBe(false);
    expect(f.items.get(DEK_AUTH_ITEM)).toEqual({ v: 'dek-1', auth: true });
    f.log.length = 0;
    expect(await f.open().load()).toBe('dek-1');
    expect(f.log).toContain('prompt');
    const s2 = f.open();
    await s2.switchTo('standard', await s2.load());
    expect(f.meta.level).toBe('standard');
    expect(f.items.has(DEK_AUTH_ITEM)).toBe(false);
    expect(f.items.get(DEK_ITEM)).toEqual({ v: 'dek-1', auth: false });
  });

  it.each(['meta', `remove:${DEK_ITEM}`])('切換中斷（%s）不遺失：下次開 App 完成切換，DEK 不變', async (at) => {
    const f = fakeStore();
    const s = f.open();
    const raw = await s.load();
    f.crash(at);
    await expect(s.switchTo('enhanced', raw)).rejects.toThrow('當掉');
    f.crash(null);
    expect(await f.open().load()).toBe('dek-1');
    expect(f.meta.level).toBe('enhanced');
    expect(f.meta.pendingLevel).toBeUndefined();
    expect(f.items.has(DEK_ITEM)).toBe(false);
  });

  it('寫入目標位置就當掉：原本位置還在，下次重試', async () => {
    const f = fakeStore();
    const s = f.open();
    const raw = await s.load();
    f.crash(`set:${DEK_AUTH_ITEM}`);
    await expect(s.switchTo('enhanced', raw)).rejects.toThrow('當掉');
    f.crash(null);
    expect(f.items.get(DEK_ITEM)?.v).toBe('dek-1');
    expect(await f.open().load()).toBe('dek-1');
    expect(f.meta.level).toBe('enhanced');
  });

  it('生物辨識變更（加強的金鑰失效）：不默默重建，丟 DekLostError；重設後回標準、新金鑰', async () => {
    const f = fakeStore();
    const s = f.open();
    await s.switchTo('enhanced', await s.load());
    f.invalidateBiometric();
    await expect(f.open().load()).rejects.toBeInstanceOf(DekLostError);
    expect(f.items.size).toBe(0);
    const raw = await f.open().reset();
    expect(raw).toBe('dek-2');
    expect(f.meta).toMatchObject({ level: 'standard', hasDek: true });
    expect(f.meta.appLock).toBeUndefined();
  });
});
