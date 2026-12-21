/**
 * 助手對話輔助（只讀本機資料，不呼叫模型）：閒聊回覆、修改上一張卡片、
 * 「這個月花了多少」「什麼快過期」「冰箱有什麼」直接在手機上算好回答。
 */
import { formatNtd, LEDGER_CATEGORIES, locationPath, spendRange, type CardEdit, type ListQuery, type SmallTalk, type SpendQuery } from '@home/shared';
import { batchViews, itemViews, locationNodes } from '../modules/inventory/data';
import { entryViews } from '../modules/ledger/data';
import type { Card, CardKind } from './assistant';
import type { SyncState } from './sync';

export function talkReply(kind: SmallTalk, help: string): string {
  switch (kind) {
    case 'thanks': return '不客氣！還有需要再叫我。';
    case 'bye': return '好的，有需要再叫我。';
    case 'praise': return '謝謝！很高興幫上忙。';
    case 'hello': return `你好！${help}`;
    default: return help;
  }
}

const AMOUNT_CARDS: CardKind[] = ['purchase', 'entry', 'vehicle', 'billRemind', 'billPaid', 'goalDeposit', 'goalCreate'];
const QTY_CARDS: CardKind[] = ['purchase', 'consume', 'discard', 'shopping'];
const ITEM_CARDS: CardKind[] = ['purchase', 'consume', 'discard', 'shopping', 'expiry'];

/** 「改成 150」：修改還沒確認的卡片；這張卡沒有那一格就回 null */
export function applyCardEdit(card: Card, e: CardEdit): { card: Card; text: string } | null {
  const f = { ...card.fields };
  const done: string[] = [];
  if (e.amount != null) {
    if (!AMOUNT_CARDS.includes(card.kind)) return null;
    f.amount = String(e.amount);
    done.push(`金額改成 ${formatNtd(e.amount)}`);
  }
  if (e.quantity != null) {
    if (!QTY_CARDS.includes(card.kind)) return null;
    f.quantity = String(e.quantity);
    if (e.unit) f.unit = e.unit;
    done.push(`數量改成 ${e.quantity}${e.unit ?? f.unit ?? ''}`);
  }
  if (e.date) {
    f.date = e.date;
    done.push(`日期改成 ${e.date.replace(/-/g, '/')}`);
  }
  if (e.title) {
    if (ITEM_CARDS.includes(card.kind)) f.item = e.title; else f.title = e.title;
    done.push(`名稱改成「${e.title}」`);
  }
  if (!done.length) return null;
  return { card: { ...card, fields: f }, text: `已把${done.join('、')}，確認後才會寫入。` };
}

/** 共用帳的收支合計（不含個人帳） */
export function spendAnswer(s: SyncState, q: SpendQuery, today: string): string {
  const r = spendRange(q.range, today);
  const rows = entryViews(s, null, () => null).filter((e) => !e.ownerUserId && e.type === q.type && e.date >= r.from && e.date <= r.to && e.amount != null);
  const word = q.type === 'Income' ? '收入' : '支出';
  if (!rows.length) return `${r.label}共用帳還沒有${word}紀錄。`;
  const total = rows.reduce((n, e) => n + (e.amount ?? 0), 0);
  const by = new Map<string, number>();
  for (const e of rows) by.set(e.category, (by.get(e.category) ?? 0) + (e.amount ?? 0));
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, v]) => `${LEDGER_CATEGORIES.find((c) => c.key === k)?.name ?? '其他'} ${formatNtd(v)}`);
  return `${r.label}共用帳${word} ${formatNtd(total)}，共 ${rows.length} 筆${top.length > 1 ? `（${top.join('、')}）` : ''}。`;
}

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const list = (names: string[], max = 8) => `${names.slice(0, max).join('、')}${names.length > max ? ` 等 ${names.length} 樣` : ''}`;

/** 「什麼快過期」（7 天內）、「什麼快用完」、「冰箱有什麼」 */
export function listAnswer(s: SyncState, q: ListQuery, today: string): { text: string; href: string } {
  const items = itemViews(s).filter((i) => i.trackingType === 'Consumable');
  if (q.kind === 'low') {
    const low = items.filter((i) => i.low).map((i) => i.name);
    return { text: low.length ? `快用完：${list(low)}。可以說「記得買${low[0]}」加到採購清單。` : '目前沒有快用完的東西。', href: '/items' };
  }
  if (q.kind === 'expiring') {
    const soon: Array<{ name: string; date: string }> = [];
    const limit = addDays(today, 7);
    for (const i of items) {
      const b = batchViews(s, i.id).find((x) => x.expiryDate && x.expiryDate <= limit);
      if (b) soon.push({ name: i.name, date: b.expiryDate! });
    }
    soon.sort((a, b) => (a.date < b.date ? -1 : 1));
    const fmt = soon.map((x) => `${x.name}（${x.date < today ? '已過期' : md(x.date)}）`);
    return { text: soon.length ? `7 天內到期：${list(fmt)}。` : '7 天內沒有要到期的東西。', href: '/due' };
  }
  const nodes = locationNodes(s);
  const inPlace = (locId: string | null | undefined) => !!locId && locationPath(nodes, locId).includes(q.place);
  if (!nodes.some((n) => inPlace(n.id))) return { text: `還沒有叫「${q.place}」的位置。`, href: '/items?view=locations' };
  const here = items.filter((i) => batchViews(s, i.id).some((b) => inPlace(b.locationId ?? i.defaultLocationId))).map((i) => i.name);
  return { text: here.length ? `${q.place}裡有：${list(here)}。` : `${q.place}裡目前沒有登記的東西。`, href: '/items?view=locations' };
}
