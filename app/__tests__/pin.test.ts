import { isSecretKey } from '../src/data/secretKeys';
import { clearPin, hasPin, PIN_KEY, readPin, setPin, verifyPin } from '../src/data/pin';
import { readSecret } from '../src/data/secrets';
import { persist } from '../src/data/persist';

jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001', getRandomBytes: (k: number) => Uint8Array.from({ length: k }, (_, i) => i + 1) }));

describe('App 內 PIN 保存（#94）', () => {
  it('存在加密區（機密鍵名），只有雜湊＋鹽，一般快取讀不到', async () => {
    expect(isSecretKey(PIN_KEY)).toBe(true);
    await setPin('2580');
    expect(await hasPin()).toBe(true);
    const raw = await readSecret<Record<string, unknown>>(PIN_KEY);
    expect(JSON.stringify(raw)).not.toContain('2580');
    expect(raw).toMatchObject({ salt: '0102030405060708090a0b0c0d0e0f10', hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    await expect(persist.read(PIN_KEY)).rejects.toThrow();
  });

  it('錯誤次數與冷卻寫回加密區（重開 App 仍有效）；答對歸零；清除後沒有 PIN', async () => {
    await setPin('2580');
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) await verifyPin('1111', now);
    expect((await readPin())?.coolUntil).toBe(now + 30_000);
    const during = await verifyPin('2580', now + 1000);
    expect(during?.ok).toBe(false);
    const ok = await verifyPin('2580', now + 31_000);
    expect(ok?.ok).toBe(true);
    expect((await readPin())?.lockouts).toBe(0);
    await clearPin();
    expect(await hasPin()).toBe(false);
    expect(await verifyPin('2580')).toBeNull();
  }, 30_000);
});
