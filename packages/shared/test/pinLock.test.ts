import { describe, expect, it } from 'vitest';
import { afterPinFail, checkPin, cooldownFor, cooldownText, makePinRecord, normalizePinRecord, PIN_COOLDOWN_CAP_MS, pinCheckText, pinCooldownLeft, pinProblem } from '../src/pinLock';

const SALT = '00112233445566778899aabbccddeeff';
const ITER = 1000; // 測試用少一點

describe('App 內 PIN（#94）', () => {
  it('格式：4–6 位數字、不可全部相同、兩次要一樣', () => {
    expect(pinProblem('1234')).toBeNull();
    expect(pinProblem('123456')).toBeNull();
    expect(pinProblem('123')).toMatch(/4–6/);
    expect(pinProblem('1234567')).toMatch(/4–6/);
    expect(pinProblem('12a4')).toMatch(/數字/);
    expect(pinProblem('0000')).toMatch(/重複/);
    expect(pinProblem('1234', '1235')).toMatch(/不一樣/);
  });

  it('只存雜湊＋鹽，不含 PIN 本身；同一個 PIN 換鹽雜湊不同', async () => {
    const r = await makePinRecord('2580', SALT, ITER);
    expect(JSON.stringify(r)).not.toContain('2580');
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    const r2 = await makePinRecord('2580', 'ffeeddccbbaa99887766554433221100', ITER);
    expect(r2.hash).not.toBe(r.hash);
    await expect(makePinRecord('12', SALT, ITER)).rejects.toThrow();
  });

  it('答對通過並歸零；答錯算次數', async () => {
    let r = await makePinRecord('2580', SALT, ITER);
    const bad = await checkPin(r, '1111', 0);
    expect(bad.ok).toBe(false);
    if (!bad.ok) { expect(bad.left).toBe(4); expect(pinCheckText(bad)).toBe('PIN 不正確，還可以再試 4 次'); }
    r = bad.record;
    const ok = await checkPin(r, '2580', 1);
    expect(ok.ok).toBe(true);
    expect(ok.record.fails).toBe(0);
  });

  it('錯 5 次冷卻 30 秒；冷卻中不比對（輸入正確也不行）；之後每錯一次加倍', async () => {
    let r = await makePinRecord('2580', SALT, ITER);
    let now = 1_000_000;
    for (let i = 0; i < 4; i++) r = (await checkPin(r, '1111', now)).record;
    expect(pinCooldownLeft(r, now)).toBe(0);
    const fifth = await checkPin(r, '1111', now);
    r = fifth.record;
    expect(pinCooldownLeft(r, now)).toBe(30_000);
    if (!fifth.ok) expect(pinCheckText(fifth)).toBe('錯太多次，請等 30 秒再試');
    const during = await checkPin(r, '2580', now + 10_000);
    expect(during.ok).toBe(false);
    if (!during.ok) expect(during.reason).toBe('cooldown');
    now += 31_000;
    r = (await checkPin(r, '1111', now)).record;
    expect(pinCooldownLeft(r, now)).toBe(60_000);
    now += 61_000;
    r = (await checkPin(r, '1111', now)).record;
    expect(pinCooldownLeft(r, now)).toBe(120_000);
    now += 121_000;
    const ok = await checkPin(r, '2580', now);
    expect(ok.ok).toBe(true);
    expect(ok.record).toMatchObject({ fails: 0, lockouts: 0, coolUntil: 0 });
  });

  it('冷卻有上限 30 分鐘；文字', () => {
    expect(cooldownFor(0)).toBe(30_000);
    expect(cooldownFor(3)).toBe(240_000);
    expect(cooldownFor(50)).toBe(PIN_COOLDOWN_CAP_MS);
    expect(cooldownText(90_000)).toBe('請等 2 分鐘再試');
  });

  it('afterPinFail 純函式；壞掉的紀錄回 null', () => {
    const r = { v: 1 as const, salt: SALT, hash: 'x', iter: 1, fails: 4, lockouts: 0, coolUntil: 0 };
    expect(afterPinFail(r, 5).coolUntil).toBe(30_005);
    expect(normalizePinRecord(null)).toBeNull();
    expect(normalizePinRecord({ salt: SALT, hash: 'h', fails: -3 })?.fails).toBe(0);
  });
});
