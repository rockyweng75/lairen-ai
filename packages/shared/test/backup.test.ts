import { webcrypto } from 'crypto';
import { describe, expect, it } from 'vitest';
import { BACKUP_KDF, BACKUP_PREFIX, BACKUP_VERSION, decryptBackup, encryptBackup, isBackupCode, passphraseProblem, restoreGaps, type HouseholdBackup } from '../src/sync/backup';
import { fromBase64Url, toBase64Url } from '../src/sync/crypto';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

/** 測試用較小的參數（正式參數另測一次）；金鑰用長字串，避免短字串碰巧出現在隨機密文造成誤判 */
const FAST = { name: 'scrypt' as const, N: 2 ** 10, r: 8, p: 1 };
const PASS = '我家的貓叫小黑 2026';
const sample: HouseholdBackup = {
  v: 1, householdId: 'h-1234', name: '甜蜜的家', memberId: 'm-1', key: 'KEY2-SENTINEL-BBBB', epoch: 2, keys: { 1: 'KEY1-SENTINEL-AAAA', 2: 'KEY2-SENTINEL-BBBB' },
  sync: { kind: 'relay', url: 'http://nas:8787', token: 'token-abcdefghijklmnop' },
  personal: { version: 3, keys: { 1: 'PERSONAL1-SENTINEL', 2: 'PERSONAL2-SENTINEL', 3: 'PERSONAL3-SENTINEL' } }, ownPersonalKey: 'OWNKEY-SENTINEL-CCCC', createdAt: '2026-11-24T00:00:00Z',
};

describe('加密匯出家庭金鑰（#56）', () => {
  it('加密後解得回來；密文不含任何金鑰、權杖或家庭名稱', async () => {
    const code = await encryptBackup(sample, PASS, { kdf: FAST });
    expect(isBackupCode(code)).toBe(true);
    const inner = Buffer.from(fromBase64Url(code.slice(BACKUP_PREFIX.length))).toString();
    for (const s of ['KEY1-SENTINEL-AAAA', 'KEY2-SENTINEL-BBBB', 'PERSONAL3-SENTINEL', 'OWNKEY-SENTINEL-CCCC', 'token-abcdefghijklmnop', '甜蜜的家', 'h-1234']) expect(inner).not.toContain(s);
    expect(JSON.parse(inner).kdf).toMatchObject({ name: 'scrypt', N: 1024, r: 8, p: 1 });
    expect(await decryptBackup(code, PASS)).toEqual(sample);
  });

  it('通關密語錯誤、密文或參數被竄改都解不開', async () => {
    const code = await encryptBackup(sample, PASS, { kdf: FAST });
    await expect(decryptBackup(code, '我家的貓叫小白 2026')).rejects.toThrow('通關密語不正確');
    const env = JSON.parse(Buffer.from(fromBase64Url(code.slice(BACKUP_PREFIX.length))).toString());
    const ct = fromBase64Url(env.ct);
    ct[0] ^= 1;
    const tampered = BACKUP_PREFIX + toBase64Url(Buffer.from(JSON.stringify({ ...env, ct: toBase64Url(ct) })));
    await expect(decryptBackup(tampered, PASS)).rejects.toThrow('通關密語不正確');
    // 降低 KDF 參數（想讓暴力破解變快）：AAD 綁住參數，解不開
    const weaker = BACKUP_PREFIX + toBase64Url(Buffer.from(JSON.stringify({ ...env, kdf: { ...env.kdf, N: 512 } })));
    await expect(decryptBackup(weaker, PASS)).rejects.toThrow('通關密語不正確');
  });

  it('拒絕要求過大記憶體的參數與格式錯誤', async () => {
    const env = { v: 1, kdf: { name: 'scrypt', N: 2 ** 22, r: 8, p: 1, salt: 'AAAA' }, nonce: 'AAAA', ct: 'AAAA' };
    await expect(decryptBackup(BACKUP_PREFIX + toBase64Url(Buffer.from(JSON.stringify(env))), PASS)).rejects.toThrow('不受支援');
    await expect(decryptBackup(BACKUP_PREFIX + 'not-json', PASS)).rejects.toThrow('格式不正確');
    await expect(decryptBackup('homeinv1:abc', PASS)).rejects.toThrow('不是家庭金鑰備份碼');
  });

  it('通關密語規則：至少 10 字、不能太單調、兩次一致', () => {
    expect(passphraseProblem('short')).toMatch('至少 10');
    expect(passphraseProblem('aaaaaaaaaaaa')).toMatch('單調');
    expect(passphraseProblem(PASS, PASS + 'x')).toMatch('不一樣');
    expect(passphraseProblem(PASS, PASS)).toBeNull();
    // 全形與半形視為相同（NFKC）
    expect(passphraseProblem('ＡＢＣＤ１２３４５６', 'ABCD123456')).toBeNull();
  });

  it('不接受太短的通關密語', async () => {
    await expect(encryptBackup(sample, '123', { kdf: FAST })).rejects.toThrow('至少');
  });

  it('正式參數（scrypt N=2^15, r=8, p=3）可以完成', async () => {
    expect(BACKUP_KDF).toEqual({ name: 'scrypt', N: 32768, r: 8, p: 3 });
    const code = await encryptBackup(sample, PASS);
    expect((await decryptBackup(code, PASS)).householdId).toBe('h-1234');
  }, 30000);
});

describe('備份 v2：自備金鑰與親友圈（#112）', () => {
  const v2: HouseholdBackup = {
    ...sample, v: 2, included: ['byok', 'circles'],
    extras: { online: { provider: 'gemini', apiKey: 'AIZA-ONLINE-SENTINEL' }, lifeKeys: { tdx: { id: 'TDX-SENTINEL' } }, circles: [{ id: 'c1', ring: { epoch: 1, keys: { 1: 'CIRCLE-KEY-SENTINEL' } } }] },
  };
  it('v2 加密後解得回來；密文不含自備金鑰與圈金鑰', async () => {
    const code = await encryptBackup(v2, PASS, { kdf: FAST });
    const inner = Buffer.from(fromBase64Url(code.slice(BACKUP_PREFIX.length))).toString();
    for (const s of ['AIZA-ONLINE-SENTINEL', 'TDX-SENTINEL', 'CIRCLE-KEY-SENTINEL']) expect(inner).not.toContain(s);
    expect(await decryptBackup(code, PASS)).toEqual(v2);
    expect(restoreGaps(v2)).toEqual(['App 鎖、模組上鎖與 App 內 PIN（如果有使用）', '分享給家人的金鑰（如果有分享，請在新手機重新開啟）']);
  });
  it('v1（舊版 App 產生）照常還原，提示要重新設定自備金鑰與親友圈', async () => {
    const b = await decryptBackup(await encryptBackup(sample, PASS, { kdf: FAST }), PASS);
    expect(b.v).toBe(1);
    expect(b.extras).toBeUndefined();
    expect(restoreGaps(b).slice(0, 2)).toEqual(['自備金鑰（線上模型、生活資訊）', '親友圈（請重新請親友邀請）']);
  });
  it('沒勾的項目即使 extras 有內容也不還原；不認得的勾選項目忽略', async () => {
    const code = await encryptBackup({ ...v2, included: ['circles', 'pin' as never] }, PASS, { kdf: FAST });
    const b = await decryptBackup(code, PASS);
    expect(b.included).toEqual(['circles']);
    expect(b.extras).toEqual({ circles: v2.extras!.circles });
    expect(restoreGaps(b)[0]).toBe('自備金鑰（線上模型、生活資訊）');
  });
  it('比這版 App 新的備份格式：請先更新 App', async () => {
    const code = await encryptBackup({ ...sample, v: 3 as never }, PASS, { kdf: FAST });
    await expect(decryptBackup(code, PASS)).rejects.toThrow('請先更新 App');
  });
  it('BACKUP_VERSION 是 2', () => expect(BACKUP_VERSION).toBe(2));
});
