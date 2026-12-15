import { describe, expect, it } from 'vitest';
import { classifyScan, invoiceNeedsRight, isValidProductBarcode, mergeInvoiceRight, normalizeProductName, parseInvoiceLeft, rocToIso, toBase64Url } from '../src';
import { utf8ToBytes } from '@noble/ciphers/utils.js';

const hex = (n: number) => n.toString(16).toUpperCase().padStart(8, '0');
export function sampleLeft(opts: { number?: string; encoding?: 1 | 2; items?: Array<[string, number, number]>; total?: number; count?: number } = {}) {
  const items = opts.items ?? [['衛生紙12捲', 2, 89], ['鮮奶936ml', 1, 95]];
  const total = opts.total ?? items.reduce((n, [, q, p]) => n + q * p, 0);
  const enc = opts.encoding ?? 1;
  const head = `${opts.number ?? 'AB12345678'}1151113${'1234'}${hex(Math.round(total / 1.05))}${hex(total)}00000000${'12345678'}${'A'.repeat(24)}`;
  const body = items.map(([n, q, p]) => `${enc === 2 ? toBase64Url(utf8ToBytes(n)) : n}:${q}:${p}`).join(':');
  return `${head}:**********:${items.length}:${opts.count ?? items.length}:${enc}:${body}`;
}

describe('電子發票 QR', () => {
  it('解析左 QR：號碼、民國日期、總額、賣方、品項', () => {
    const inv = parseInvoiceLeft(sampleLeft())!;
    expect(inv).toMatchObject({ number: 'AB12345678', date: '2026-11-13', totalAmount: 273, sellerId: '12345678', itemCount: 2 });
    expect(inv.lines).toEqual([{ name: '衛生紙12捲', quantity: 2, unitPrice: 89 }, { name: '鮮奶936ml', quantity: 1, unitPrice: 95 }]);
    expect(invoiceNeedsRight(inv)).toBe(false);
  });
  it('Base64 品名、右 QR 接續品項', () => {
    const inv = parseInvoiceLeft(sampleLeft({ encoding: 2, items: [['洋芋片', 1, 59]], count: 2, total: 108 }))!;
    expect(inv.lines[0].name).toBe('洋芋片');
    expect(invoiceNeedsRight(inv)).toBe(true);
    const merged = mergeInvoiceRight(inv, `**${toBase64Url(utf8ToBytes('可樂'))}:1:49`);
    expect(merged.lines.map((l) => l.name)).toEqual(['洋芋片', '可樂']);
    expect(invoiceNeedsRight(merged)).toBe(false);
  });
  it('格式錯誤回傳 null；民國日期轉換', () => {
    expect(parseInvoiceLeft('hello')).toBeNull();
    expect(rocToIso('1151313')).toBeNull();
    expect(rocToIso('1150101')).toBe('2026-01-01');
  });
});

describe('條碼', () => {
  it('EAN 檢查碼與分類', () => {
    expect(isValidProductBarcode('4710088432018')).toBe(true);
    expect(isValidProductBarcode('4710088432019')).toBe(false);
    expect(isValidProductBarcode('96385074')).toBe(true);
    expect(classifyScan(sampleLeft())).toBe('invoiceLeft');
    expect(classifyScan('**可樂:1:49')).toBe('invoiceRight');
    expect(classifyScan('4710088432018')).toBe('barcode');
    expect(normalizeProductName('ＡＢＣ 衛生紙 ')).toBe('abc衛生紙');
  });
});
