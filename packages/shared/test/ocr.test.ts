import { describe, expect, it } from 'vitest';
import { expiryFromText, looksLikeReceipt, receiptTextSystemPrompt } from '../src';

const today = '2026-11-16';

describe('expiryFromText：日期格式', () => {
  it.each([
    ['2026.12.01', '2026-12-01'],
    ['2026/12/01', '2026-12-01'],
    ['2026-12-1', '2026-12-01'],
    ['2026 年 12 月 1 日', '2026-12-01'],
    ['20261201', '2026-12-01'],
    ['１１５．１２．０１', '2026-12-01'],
    ['115.12.01', '2026-12-01'],
    ['115年12月01日', '2026-12-01'],
    ['01.12.2026', '2026-12-01'],
    ['12/25/2026', '2026-12-25'],
  ])('%s → %s', (text, expected) => {
    expect(expiryFromText(text, today)).toBe(expected);
  });

  it('只有年月時取月底', () => {
    expect(expiryFromText('有效期限 2027.02', today)).toBe('2027-02-28');
    expect(expiryFromText('2028/02', today)).toBe('2028-02-29');
    expect(expiryFromText('115年12月', today)).toBe('2026-12-31');
    expect(expiryFromText('EXP 12/26', today)).toBe('2026-12-31');
    expect(expiryFromText('EXP: 06/2027', today)).toBe('2027-06-30');
    expect(expiryFromText('BEST BEFORE 03.27', today)).toBe('2027-03-31');
  });

  it('不合法的日期與沒有日期的文字回傳 null', () => {
    expect(expiryFromText('', today)).toBeNull();
    expect(expiryFromText('鮮乳 936ml 冷藏 0-7°C', today)).toBeNull();
    expect(expiryFromText('2026.13.01', today)).toBeNull();
    expect(expiryFromText('2026.02.30', today)).toBeNull();
    // 商品條碼不是日期
    expect(expiryFromText('4710088412345', today)).toBeNull();
    // 沒有標示的「12/26」不猜
    expect(expiryFromText('12/26', today)).toBeNull();
  });
});

describe('expiryFromText：多個日期', () => {
  it('取標示有效期限者，不取製造日期', () => {
    expect(expiryFromText('製造日期：2026.11.10\n有效日期：2026.11.24', today)).toBe('2026-11-24');
    expect(expiryFromText('有效日期 2026/11/24 製造日期 2026/11/10', today)).toBe('2026-11-24');
    expect(expiryFromText('保存期限：115.05.20　製造日期：114.11.20', today)).toBe('2026-05-20');
    expect(expiryFromText('賞味期限 2027.01.15', today)).toBe('2027-01-15');
    expect(expiryFromText('MFG 2026.10.01 EXP 2027.10.01', today)).toBe('2027-10-01');
  });

  it('標示在上一行、日期在下一行', () => {
    expect(expiryFromText('有效日期\n2026.12.20\n製造日期\n2026.11.20', today)).toBe('2026-12-20');
  });

  it('日期後面接「到期」「前食用」', () => {
    expect(expiryFromText('2026.11.01 2026.12.05前食用完畢', today)).toBe('2026-12-05');
  });

  it('都沒有標示時取最晚、且不早於今天往前一年的日期', () => {
    expect(expiryFromText('2026.11.10 2027.05.10', today)).toBe('2027-05-10');
    expect(expiryFromText('2024.01.01', today)).toBeNull();
    expect(expiryFromText('2025.11.16', today)).toBe('2025-11-16');
    expect(expiryFromText('2025.11.15', today)).toBeNull();
  });

  it('只有製造日期時仍取最晚的日期（由使用者在確認卡片修正）', () => {
    expect(expiryFromText('製造日期 2026.11.10', today)).toBe('2026-11-10');
  });
});

describe('收據文字', () => {
  it('像收據：有合計等字樣且有多個金額', () => {
    expect(looksLikeReceipt('全聯福利中心\n鮮乳 936ml  95\n衛生紙 219\n合計 314')).toBe(true);
    expect(looksLikeReceipt('有效日期 2026.12.01')).toBe(false);
    expect(looksLikeReceipt('合計')).toBe(false);
  });
  it('整理收據的提示只送文字，要求同一種 JSON', () => {
    const p = receiptTextSystemPrompt(today);
    expect(p).toContain('"kind":"receipt"');
    expect(p).toContain(today);
  });
});
