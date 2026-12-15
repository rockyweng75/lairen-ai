import { bytesToUtf8 } from '@noble/ciphers/utils.js';
import { fromBase64Url } from './sync/crypto';

/**
 * 台灣電子發票證明聯 QR Code（財政部規格）
 * 左 QR：發票字軌 10、民國日期 7、隨機碼 4、銷售額 8（16 進位）、總計額 8（16 進位）、買方統編 8、賣方統編 8、加密驗證 24，
 *        之後以「:」分隔：營業人自行使用區、此 QR 品目筆數、總品目筆數、中文編碼（0 Big5／1 UTF-8／2 Base64）、品名:數量:單價…
 * 右 QR：以「**」開頭，接續品名:數量:單價…
 */
export interface InvoiceLineParsed {
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface InvoiceParsed {
  number: string;
  date: string; // YYYY-MM-DD
  randomCode: string;
  salesAmount: number;
  totalAmount: number;
  buyerId: string;
  sellerId: string;
  /** 總品目筆數（含右 QR） */
  itemCount: number;
  encoding: 0 | 1 | 2;
  lines: InvoiceLineParsed[];
  /** 品名無法解碼（Big5 且裝置不支援）時為 true */
  namesUnreadable: boolean;
}

const LEFT = /^([A-Z]{2}\d{8})(\d{7})(\d{4})([0-9A-Fa-f]{8})([0-9A-Fa-f]{8})(\d{8})(\d{8})(.{24})/;

export function isInvoiceLeftQr(text: string): boolean {
  return LEFT.test(text.trim());
}

export function isInvoiceRightQr(text: string): boolean {
  return text.trim().startsWith('**');
}

/** 民國年 yyyMMdd → YYYY-MM-DD */
export function rocToIso(roc: string): string | null {
  if (!/^\d{7}$/.test(roc)) return null;
  const y = Number(roc.slice(0, 3)) + 1911;
  const m = roc.slice(3, 5);
  const d = roc.slice(5, 7);
  const iso = `${y}-${m}-${d}`;
  return Number.isNaN(Date.parse(iso)) || Number(m) < 1 || Number(m) > 12 ? null : iso;
}

function decodeName(raw: string, encoding: number): string | null {
  if (encoding === 2) {
    try {
      return bytesToUtf8(fromBase64Url(raw.replace(/\+/g, '-').replace(/\//g, '_')));
    } catch {
      return null;
    }
  }
  if (encoding === 0) {
    // 掃描器通常已把 Big5 轉成文字；若是亂碼（含替代字元）視為無法辨識
    return /�/.test(raw) ? null : raw;
  }
  return raw;
}

function parseItems(fields: string[], encoding: number): { lines: InvoiceLineParsed[]; unreadable: boolean } {
  const lines: InvoiceLineParsed[] = [];
  let unreadable = false;
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const name = decodeName(fields[i], encoding);
    const quantity = Number(fields[i + 1]);
    const unitPrice = Number(fields[i + 2]);
    if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) break;
    if (name === null) unreadable = true;
    lines.push({ name: name ?? `品項 ${lines.length + 1}`, quantity, unitPrice });
  }
  return { lines, unreadable };
}

export function parseInvoiceLeft(text: string): InvoiceParsed | null {
  const s = text.trim();
  const m = s.match(LEFT);
  if (!m) return null;
  const date = rocToIso(m[2]);
  if (!date) return null;
  const rest = s.slice(77).split(':');
  // rest[0] 為空字串（以「:」開頭）、rest[1] 自行使用區、rest[2] 本 QR 筆數、rest[3] 總筆數、rest[4] 編碼
  const encoding = (Number(rest[4]) || 1) as 0 | 1 | 2;
  const { lines, unreadable } = rest.length > 5 ? parseItems(rest.slice(5), encoding) : { lines: [], unreadable: false };
  return {
    number: m[1], date, randomCode: m[3], salesAmount: parseInt(m[4], 16), totalAmount: parseInt(m[5], 16), buyerId: m[6], sellerId: m[7],
    itemCount: Number(rest[3]) || lines.length, encoding: [0, 1, 2].includes(encoding) ? encoding : 1, lines, namesUnreadable: unreadable,
  };
}

/** 合併右 QR 的品項 */
export function mergeInvoiceRight(inv: InvoiceParsed, text: string): InvoiceParsed {
  const s = text.trim();
  if (!s.startsWith('**')) return inv;
  const { lines, unreadable } = parseItems(s.slice(2).split(':'), inv.encoding);
  return { ...inv, lines: [...inv.lines, ...lines], namesUnreadable: inv.namesUnreadable || unreadable };
}

/** 是否還缺右 QR 的品項 */
export const invoiceNeedsRight = (inv: InvoiceParsed) => inv.lines.length < inv.itemCount;

/** EAN-13／EAN-8／UPC-A 檢查碼 */
export function isValidProductBarcode(code: string): boolean {
  if (!/^\d{8}$|^\d{12,13}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((n, d, i) => n + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** 掃描結果分類 */
export function classifyScan(text: string): 'invoiceLeft' | 'invoiceRight' | 'barcode' | 'unknown' {
  const s = text.trim();
  if (isInvoiceLeftQr(s)) return 'invoiceLeft';
  if (isInvoiceRightQr(s)) return 'invoiceRight';
  if (/^[0-9A-Za-z\-.]{6,32}$/.test(s)) return 'barcode';
  return 'unknown';
}

/** 品名比對用的正規化（去空白、全形轉半形、轉小寫） */
export function normalizeProductName(s: string): string {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .toLowerCase();
}
