import type { LifeFetcher, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { taipeiDate, taipeiMs } from './time';

/**
 * 統一發票對獎（#49）：只下載財政部公布的中獎號碼（invoice.etax.nat.gov.tw/invoice.xml，免申請），
 * 和手機上已存的發票號碼比對；發票號碼不上傳。規則依財政部「統一發票中獎號碼」頁（2026-11-19 查詢）：
 * 特別獎、特獎、頭獎 8 碼全中；二～六獎依頭獎末 7～3 碼；增開六獎末 3 碼。
 * 單數月 25 日開獎（上上期兩個月），領獎期間為開獎次月 6 日起 3 個月（至第 4 個月 5 日）。
 */
export interface InvoiceDraw {
  /** 期別：民國年＋起始月，例 11507＝115 年 7–8 月 */
  period: string;
  special: string | null;
  grand: string | null;
  first: string[];
  extraSixth: string[];
}

export type PrizeKey = 'special' | 'grand' | 'first' | 'second' | 'third' | 'fourth' | 'fifth' | 'sixth' | 'extraSixth';
export const PRIZES: Record<PrizeKey, { label: string; amount: number }> = {
  special: { label: '特別獎', amount: 10_000_000 },
  grand: { label: '特獎', amount: 2_000_000 },
  first: { label: '頭獎', amount: 200_000 },
  second: { label: '二獎', amount: 40_000 },
  third: { label: '三獎', amount: 10_000 },
  fourth: { label: '四獎', amount: 4_000 },
  fifth: { label: '五獎', amount: 1_000 },
  sixth: { label: '六獎', amount: 200 },
  extraSixth: { label: '增開六獎', amount: 200 },
};

/** 發票號碼取 8 碼數字（「AB-12345678」「ab12345678」） */
export const invoiceDigits = (no: string) => {
  const d = no.replace(/[^0-9]/g, '');
  return d.length >= 8 ? d.slice(-8) : null;
};

export function matchInvoice(no: string, draw: InvoiceDraw): { prize: PrizeKey; amount: number } | null {
  const d = invoiceDigits(no);
  if (!d) return null;
  const hit = (prize: PrizeKey) => ({ prize, amount: PRIZES[prize].amount });
  if (draw.special && d === draw.special) return hit('special');
  if (draw.grand && d === draw.grand) return hit('grand');
  const tails: PrizeKey[] = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
  for (let i = 0; i < tails.length; i++) {
    const n = 8 - i;
    if (draw.first.some((f) => f.slice(-n) === d.slice(-n))) return hit(tails[i]);
  }
  if (draw.extraSixth.some((x) => d.slice(-3) === x)) return hit('extraSixth');
  return null;
}

// ── 期別與日期 ─────────────────────────────

/** 發票日期 → 期別（1–2 月＝01、3–4 月＝03…） */
export function periodOf(date: string): string {
  const y = Number(date.slice(0, 4)) - 1911;
  const m = Number(date.slice(5, 7));
  const start = m % 2 === 1 ? m : m - 1;
  return `${y}${String(start).padStart(2, '0')}`;
}

/** 期別 → 開獎日（期末月的下個月 25 日；11–12 月在隔年 1 月） */
export function drawDateOf(period: string): string {
  const y = Number(period.slice(0, -2)) + 1911;
  const m = Number(period.slice(-2)) + 2;
  return m > 12 ? `${y + 1}-${String(m - 12).padStart(2, '0')}-25` : `${y}-${String(m).padStart(2, '0')}-25`;
}

/** 領獎期間：開獎次月 6 日起 3 個月（至第 4 個月 5 日） */
export function claimWindow(period: string): { from: string; to: string } {
  const draw = drawDateOf(period);
  const y = Number(draw.slice(0, 4));
  const m = Number(draw.slice(5, 7));
  const at = (add: number, day: number) => { const mm = m + add; const yy = y + Math.floor((mm - 1) / 12); return `${yy}-${String(((mm - 1) % 12) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`; };
  return { from: at(1, 6), to: at(4, 5) };
}

export const periodLabel = (period: string) => `${period.slice(0, -2)} 年 ${Number(period.slice(-2))}–${Number(period.slice(-2)) + 1} 月`;

/** 最近一次（含現在）已開獎的期別：單數月 25 日 13:30 後算已開獎 */
export function latestDrawnPeriod(nowMs: number): string {
  const date = taipeiDate(nowMs);
  let y = Number(date.slice(0, 4));
  let m = Number(date.slice(5, 7));
  // 往回找第一個 ≤ 現在的單數月 25 日 13:30
  for (let i = 0; i < 3; i++) {
    if (m % 2 === 1 && taipeiMs(`${y}-${String(m).padStart(2, '0')}-25`, '13:30') <= nowMs) break;
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  if (m % 2 === 0) { m -= 1; }
  const startMonth = m - 2 <= 0 ? m - 2 + 12 : m - 2;
  const startYear = m - 2 <= 0 ? y - 1 : y;
  return `${startYear - 1911}${String(startMonth).padStart(2, '0')}`;
}

export interface DrawFetchLog { attempts: number[]; got: string[] }

/**
 * 該不該抓中獎號碼：開獎日 13:30 後第一次開 App 抓一次，拿到就到下次開獎前不再抓；
 * 沒抓到（沒開 App、失敗、還沒公布）隔天（或之後第一次開 App）補抓一次——每兩個月最多 2 次。
 */
export function drawFetchDue(nowMs: number, log: DrawFetchLog): boolean {
  const period = latestDrawnPeriod(nowMs);
  if (log.got.includes(period)) return false;
  const since = taipeiMs(drawDateOf(period), '13:30');
  const tries = log.attempts.filter((a) => a >= since);
  if (tries.length >= 2) return false;
  if (!tries.length) return true;
  return taipeiDate(nowMs) > taipeiDate(tries[0]);
}

// ── 解析 ─────────────────────────────

const decode = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, ' ');

/** 從文字取各獎號碼（RSS 描述或網頁表格的純文字都適用） */
export function parseDrawText(text: string, period: string): InvoiceDraw {
  const t = decode(text).replace(/\s+/g, ' ');
  const after = (label: RegExp, len: number) => {
    const m = t.match(label);
    if (!m) return [];
    const rest = t.slice(m.index! + m[0].length);
    const stop = rest.search(/特別獎|特獎|頭獎|二獎|增開六獎|領獎|$/);
    return (rest.slice(0, stop).match(new RegExp(`(?<!\\d)\\d{${len}}(?!\\d)`, 'g')) ?? []);
  };
  const special = after(/特別獎/, 8)[0] ?? null;
  const grand = after(/(?<!特別)特獎/, 8)[0] ?? null;
  const first = after(/頭獎/, 8);
  const extraSixth = after(/增開六獎/, 3);
  if (!special && !grand && !first.length) throw new Error('沒有中獎號碼');
  return { period, special, grand, first, extraSixth };
}

/** 「115年07月、08月」「115年07~08月」→ 11507 */
export function periodFromTitle(title: string): string | null {
  const m = decode(title).match(/(\d{3})\s*年\s*(\d{1,2})\s*月?\s*[、~～\-－至]\s*(\d{1,2})\s*月/);
  if (!m) return null;
  const start = Number(m[2]);
  return start % 2 === 1 ? `${m[1]}${String(start).padStart(2, '0')}` : null;
}

/** invoice.xml（RSS）：每個 item 一期；回傳新到舊 */
export function parseInvoiceRss(xml: string): InvoiceDraw[] {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/g) ?? [];
  const out: InvoiceDraw[] = [];
  for (const it of items) {
    const title = it.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '';
    const period = periodFromTitle(title);
    if (!period) continue;
    const desc = it.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '';
    try { out.push(parseDrawText(desc, period)); } catch { /* 略過格式不符的一期 */ }
  }
  if (!out.length) throw new Error('沒有中獎號碼');
  return out.sort((a, b) => Number(b.period) - Number(a.period));
}

const DRAW_LOG = 'invoice.log';
const DRAWS = 'invoice.draws';

/** 依開獎時程抓中獎號碼；保留最近 3 期 */
export async function refreshDraws(f: LifeFetcher, nowMs: number): Promise<{ fetched: boolean; result: LifeResult<InvoiceDraw[]> | null }> {
  const log = (await f.cached<DrawFetchLog>(DRAW_LOG))?.data ?? { attempts: [], got: [] };
  if (!drawFetchDue(nowMs, log)) return { fetched: false, result: null };
  const r = await f.request({ key: 'invoice.rss', source: 'invoice', url: LIFE_SOURCES.invoice.endpoint, ttl: LIFE_TTL.invoice, force: true, parse: parseInvoiceRss });
  if (r.status === 'disabled' || r.status === 'offline' || r.status === 'budget' || r.status === 'paused' || r.status === 'deferred') return { fetched: false, result: r };
  const got = r.status === 'fresh' && r.data ? r.data.map((d) => d.period) : [];
  await f.writeCache(DRAW_LOG, { attempts: [...log.attempts.filter((a) => a >= nowMs - 70 * 86400_000), nowMs], got: [...new Set([...log.got, ...got])].slice(-6) });
  if (r.status === 'fresh' && r.data) {
    const prev = (await f.cached<InvoiceDraw[]>(DRAWS))?.data ?? [];
    const merged = [...r.data, ...prev.filter((p) => !r.data!.some((d) => d.period === p.period))].sort((a, b) => Number(b.period) - Number(a.period)).slice(0, 3);
    await f.writeCache(DRAWS, merged);
  }
  return { fetched: true, result: r };
}

export const cachedDraws = async (f: LifeFetcher) => (await f.cached<InvoiceDraw[]>(DRAWS))?.data ?? [];

export interface LocalInvoice { id: string; number: string; date: string; store?: string | null; purchaseId?: string | null; /** 個人帳的發票（只在本人裝置對獎） */ personal?: boolean }
export interface InvoiceWin extends LocalInvoice { prize: PrizeKey; amount: number; period: string }

/** 某一期的對獎結果（只用手機上的發票） */
export function checkPeriod(draw: InvoiceDraw, invoices: LocalInvoice[]): { checked: number; wins: InvoiceWin[]; total: number } {
  const mine = invoices.filter((i) => periodOf(i.date) === draw.period);
  const wins: InvoiceWin[] = [];
  for (const i of mine) {
    const m = matchInvoice(i.number, draw);
    if (m) wins.push({ ...i, ...m, period: draw.period });
  }
  return { checked: mine.length, wins: wins.sort((a, b) => b.amount - a.amount), total: wins.reduce((n, w) => n + w.amount, 0) };
}

/** 領獎期限前 14 天提醒（還沒領的） */
export const claimReminderDue = (period: string, today: string) => {
  const { to } = claimWindow(period);
  const remind = taipeiDate(taipeiMs(to) - 14 * 86400_000);
  return today >= remind && today <= to;
};
