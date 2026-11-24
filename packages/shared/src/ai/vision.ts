import { APP_NAME } from '../brand';
/**
 * 照片辨識（線上模型）：收據、效期標籤、商品。輸出同一種 JSON，App 驗證後產生確認卡片，不直接寫入。
 */
import { extractJson } from './intent';

export interface PhotoLine { name: string; quantity: number | null; unit: string | null; amount: number | null }
export interface PhotoResult {
  kind: 'receipt' | 'expiry' | 'product' | 'unknown';
  store: string | null;
  date: string | null;
  total: number | null;
  items: PhotoLine[];
  expiryDate: string | null;
  product: string | null;
}

export function photoSystemPrompt(today: string): string {
  return `你是${APP_NAME} App（一家人的居家管理）的照片辨識器。看照片後只輸出 JSON，不要說明或 Markdown。今天是 ${today}。
判斷照片類型：
- receipt：收據、發票、購物明細。列出品項（名稱用台灣繁體中文常見叫法，去掉品牌與規格可省略）、數量、單位、金額、商店、日期、總額。
- expiry：商品上的有效期限或製造日期標籤。expiryDate 填有效期限（YYYY-MM-DD；只有年月時填該月最後一天），product 填看得出的商品名。
- product：一般商品照片。product 填商品的常見名稱（例：洗衣精、衛生紙）。
- unknown：看不出以上任何一種。
JSON 欄位：{"kind":"receipt|expiry|product|unknown","store":字串或null,"date":"YYYY-MM-DD"或null,"total":數字或null,
"items":[{"name":字串,"quantity":數字或null,"unit":字串或null,"amount":數字或null}],"expiryDate":"YYYY-MM-DD"或null,"product":字串或null}
看不清楚的欄位填 null，不要猜。民國年請換算成西元。`;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/[,元\s]/g, ''))) ? Number(v.replace(/[,元\s]/g, '')) : null);
const str = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim() !== 'null' ? v.trim() : null);
const isoDate = (v: unknown) => { const s = str(v); return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };

export function parsePhotoJson(raw: string): { ok: true; result: PhotoResult } | { ok: false; reason: string } {
  const json = extractJson(raw);
  if (!json) return { ok: false, reason: '找不到 JSON' };
  let o: Record<string, unknown>;
  try { o = JSON.parse(json); } catch { return { ok: false, reason: 'JSON 格式錯誤' }; }
  const kind = (['receipt', 'expiry', 'product', 'unknown'] as const).find((k) => k === o.kind) ?? null;
  if (!kind) return { ok: false, reason: `kind 不合法：${String(o.kind)}` };
  const items = Array.isArray(o.items) ? (o.items as Record<string, unknown>[]).flatMap((x) => {
    const name = str(x?.name);
    return name ? [{ name, quantity: num(x.quantity), unit: str(x.unit), amount: num(x.amount) }] : [];
  }) : [];
  const r: PhotoResult = { kind, store: str(o.store), date: isoDate(o.date), total: num(o.total), items, expiryDate: isoDate(o.expiryDate), product: str(o.product) };
  if (kind === 'receipt' && !items.length && r.total == null) return { ok: false, reason: '收據沒有讀到品項或總額' };
  if (kind === 'expiry' && !r.expiryDate) return { ok: false, reason: '沒有讀到有效期限' };
  return { ok: true, result: r };
}

/** 分析類問題：只送彙總數字，回答簡短的繁體中文 */
export function analysisSystemPrompt(): string {
  return '你是家庭記帳與居家倉管的助理。只根據使用者提供的彙總數字回答，用台灣繁體中文，條列重點，不超過 150 字。數字不足以判斷時直接說明，不要編造。';
}
