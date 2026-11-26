import { formatNtd, formatQuantity, intentSystemPrompt, locationPath, ONLINE_PROVIDERS, parseIntentJson, ruleConfident, ruleParse, toBase, type Intent, type OnlineConfig, type OnlineRequest, type OpDraft, type PhotoResult } from '@home/shared';
import { batchViews, itemViews, locationNodes, type ItemView } from './inventory';
import { mutations, type Mutation } from './mutations';
import { liveRows, type SyncState } from './sync';
import type { ShoppingRow } from './ledger';

export type Engine = 'local' | 'online' | 'rules' | 'device';
export const ENGINE_LABEL: Record<Engine, string> = { local: '本機 Gemini・離線處理', online: '線上模型・已傳送文字', rules: '內建規則・離線處理', device: '手機上辨識' };
export type CardKind = 'purchase' | 'consume' | 'discard' | 'asset_event' | 'expiry';
export const CARD_TITLE: Record<CardKind, string> = { purchase: '記採購', consume: '記使用', discard: '記丟棄', asset_event: '記設備', expiry: '補效期' };

export interface CardFields {
  item: string;
  quantity: string;
  unit: string;
  amount: string;
  store: string;
  date: string;
  eventType: 'maintenance' | 'repair';
  note: string;
}
export interface Card {
  kind: CardKind;
  fields: CardFields;
  state: 'pending' | 'confirmed' | 'cancelled';
  result?: { text: string; href: string };
}
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  engine?: Engine;
  /** 退回內建規則的原因（本機逾時、格式錯誤…） */
  note?: string;
  link?: { label: string; href: string };
  card?: Card;
  /** 線上模型服務名稱（engine 為 online 時） */
  provider?: string;
  /** 使用者傳的照片（只存縮圖網址在這台裝置） */
  photo?: string;
  /** 送出彙總前的同意 */
  consent?: { question: string; summary: string; state: 'pending' | 'sent' | 'declined' };
  /** 收據辨識結果：開啟採購單確認 */
  receipt?: PhotoResult & { opened?: boolean };
  /** 快速回覆 */
  quick?: string[];
  /** #94：問題用到上鎖模組的資料，解鎖後才回答 */
  locked?: { module: string; question: string; state: 'pending' | 'done' };
}

// ── 理解：本機 Gemini → 內建規則（有把握）→ 線上模型 ──

export interface LocalModel {
  available: () => Promise<boolean>;
  generate: (system: string, input: string) => Promise<{ text: string; error: string | null }>;
}
export type EngineMode = 'auto' | 'rules';

export interface OnlineModel { config: OnlineConfig; call: (cfg: OnlineConfig, req: OnlineRequest) => Promise<string> }

/**
 * 理解一句話：本機 Gemini（可用時）→ 內建規則（有把握就直接用）→ 線上模型（有開啟才用）→ 規則結果加說明。
 * 規則看得懂的句子不呼叫線上模型；線上模型只送這句話與家裡的物品名稱。
 */
export async function understand(text: string, s: SyncState, today: string, mode: EngineMode, local: LocalModel | null, timeoutMs = 8000, online: OnlineModel | null = null, opts: { hideItems?: boolean } = {}): Promise<{ intent: Intent; engine: Engine; note?: string; provider?: string }> {
  const ctx = { today, items: liveRows<{ name: string; trackingType: string }>(s, 'item').filter((i) => i.trackingType === 'Consumable').map((i) => i.name), assets: liveRows<{ name: string; trackingType: string }>(s, 'item').filter((i) => i.trackingType === 'Asset').map((i) => i.name) };
  const parsed = ruleParse(text, ctx);
  const rules = (note?: string) => ({ intent: parsed, engine: 'rules' as const, note });
  if (mode === 'rules') return rules();
  let note: string | undefined;
  if (local && (await local.available().catch(() => false))) {
    const res = await Promise.race([local.generate(intentSystemPrompt(today), text), new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]).catch((e: Error) => ({ text: '', error: e.message }));
    if (!res) note = `本機逾時（> ${timeoutMs / 1000} 秒）`;
    else if (res.error) note = '本機模型發生錯誤';
    else {
      const p = parseIntentJson(res.text);
      if (p.ok) return { intent: p.intent, engine: 'local' };
      note = `本機輸出不合格式（${p.reason}）`;
    }
  } else if (local) note = '本機模型尚未可用';
  // 規則有把握（意圖明確、必要欄位齊全）就不送線上，省用量也不傳資料
  if (ruleConfident(parsed)) return rules(note);
  if (online) {
    const provider = ONLINE_PROVIDERS[online.config.provider].name;
    // #94：倉管上鎖且還沒解鎖時，不把物品名稱送給線上模型
    const names = opts.hideItems ? [] : [...ctx.items, ...ctx.assets].slice(0, 200);
    const system = `${intentSystemPrompt(today)}${names.length ? `\n家裡登記的物品：${names.join('、')}。item 或 asset 盡量用這些名稱。` : ''}`;
    try {
      const raw = await online.call(online.config, { system, text, json: true, maxTokens: 256 });
      const p = parseIntentJson(raw);
      if (p.ok) return { intent: p.intent, engine: 'online', provider };
      return rules(`${provider} 輸出不合格式（${p.reason}）`);
    } catch (e) {
      return rules((e as Error).message);
    }
  }
  return rules(note);
}

// ── 比對家裡的物品 ──

export function matchItem(s: SyncState, name: string | null, tracking: 'Consumable' | 'Asset'): ItemView | null {
  if (!name) return null;
  const q = name.replace(/\s/g, '');
  const list = itemViews(s).filter((i) => i.trackingType === tracking);
  const exact = list.find((i) => i.name === q);
  if (exact) return exact;
  const hits = list.filter((i) => i.name.includes(q) || q.includes(i.name));
  return hits.sort((a, b) => Math.abs(a.name.length - q.length) - Math.abs(b.name.length - q.length))[0] ?? null;
}

const HELP = '我可以幫你查庫存、記採購、記使用或丟棄、記設備保養維修。例如「用了 2 包衛生紙」「昨天在全聯買洗衣精 199 元」。';

/** 依意圖產生回覆：查詢直接回答；寫入類產生待確認卡片 */
export function respond(s: SyncState, intent: Intent, today: string, opts: { onlineProvider?: string | null; question?: string; summary?: string } = {}): Pick<ChatMessage, 'text' | 'card' | 'link' | 'consent'> {
  const blank: CardFields = { item: '', quantity: '', unit: '', amount: '', store: '', date: today, eventType: 'maintenance', note: '' };
  switch (intent.intent) {
    case 'query_stock': {
      const it = matchItem(s, intent.item, 'Consumable');
      if (!it) return { text: `家裡沒有登記「${intent.item}」。要新增的話可以到物品頁按 ＋。`, link: { label: '前往物品', href: '/items' } };
      const loc = locationPath(locationNodes(s), it.defaultLocationId);
      const soon = batchViews(s, it.id).find((b) => b.remaining > 0 && b.expiryDate);
      const parts = [`${it.name}還有 ${formatQuantity(it.stock, it.baseUnit, it.conversions)}`];
      if (loc) parts.push(`放在${loc}`);
      if (it.safetyStock != null) parts.push(it.low ? `低於安全存量 ${it.safetyStock} ${it.baseUnit}，已在採購清單` : `安全存量 ${it.safetyStock} ${it.baseUnit}`);
      if (soon) parts.push(`最早 ${soon.expiryDate!.replace(/-/g, '/')} 到期`);
      return { text: `${parts.join('，')}。`, link: { label: `查看「${it.name}」`, href: `/item/${it.id}` } };
    }
    case 'purchase':
    case 'consume':
    case 'discard': {
      const it = matchItem(s, intent.item, 'Consumable');
      const fields: CardFields = { ...blank, item: it?.name ?? intent.item ?? '', quantity: intent.quantity != null ? String(intent.quantity) : intent.allUsed && it && it.stock > 0 ? String(Math.round(it.stock * 100) / 100) : '1', unit: intent.unit ?? it?.baseUnit ?? '', amount: intent.amount != null ? String(intent.amount) : '', store: intent.store ?? '', date: intent.date ?? today };
      const text = intent.intent === 'purchase' ? '幫你整理成採購紀錄，確認後才會寫入：' : intent.intent === 'consume' ? '幫你整理成使用紀錄，確認後才會扣庫存：' : '幫你整理成丟棄紀錄，確認後才會扣庫存：';
      return { text, card: { kind: intent.intent, fields, state: 'pending' } };
    }
    case 'asset_event': {
      const it = matchItem(s, intent.asset, 'Asset');
      return { text: '幫你整理成設備紀錄，確認後才會寫入：', card: { kind: 'asset_event', fields: { ...blank, item: it?.name ?? intent.asset ?? '', amount: intent.amount != null ? String(intent.amount) : '', date: intent.date ?? today, eventType: intent.eventType ?? 'maintenance' }, state: 'pending' } };
    }
    case 'needs_cloud':
      if (opts.onlineProvider && opts.summary != null) {
        return { text: `這類分析需要把彙總數字送到 ${opts.onlineProvider}。只會送出共用帳近 3 個月的分類支出與本月預算，不含個別帳目、備註或個人帳。要送出嗎？`, consent: { question: opts.question ?? '', summary: opts.summary, state: 'pending' } };
      }
      return { text: '這類分析問題需要線上模型。可以到助手設定開啟線上模型，或先看報表與預算頁的趨勢和提示。', link: { label: '前往報表', href: '/ledger/report' } };
    default:
      return { text: HELP };
  }
}

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));

/** 確認後會：列出連動結果 */
export function cardEffects(s: SyncState, c: Card): string[] {
  const f = c.fields;
  if (c.kind === 'asset_event') {
    const out = [`記錄${f.eventType === 'repair' ? '維修' : '保養'}`];
    if (num(f.amount)) out.push(`記帳 ${formatNtd(num(f.amount)!)}（居家維護）`);
    return out;
  }
  const it = matchItem(s, f.item, 'Consumable');
  const q = num(f.quantity) ?? 0;
  if (c.kind === 'purchase') {
    const out: string[] = [];
    if (it) {
      const base = toBase(q, it.baseUnit, it.conversions, f.unit || it.baseUnit);
      out.push(`入庫 ${q} ${f.unit || it.baseUnit}${base != null && (f.unit || it.baseUnit) !== it.baseUnit ? `（${base} ${it.baseUnit}）` : ''}`);
      if (liveRows<ShoppingRow>(s, 'shopping').some((r) => r.status === 'Pending' && r.itemId === it.id)) out.push(`劃掉採購清單「${it.name}」`);
    } else out.push('家裡沒有這個物品，只記帳不入庫');
    if (num(f.amount)) out.push(`記帳 ${formatNtd(num(f.amount)!)}（日用品）`);
    return out;
  }
  if (!it) return [];
  const all = c.kind === 'consume' && q >= it.stock;
  return [all ? `全部用完（${q} ${f.unit || it.baseUnit}），用完日 ${f.date.replace(/-/g, '/')}` : `扣除 ${q} ${f.unit || it.baseUnit}（先扣最早到期的批次）`, ...(all ? ['加入採購清單'] : [])];
}

/** 加上來源對話（SourceMessageId），追溯資料由哪段對話產生 */
function tagSource(ops: OpDraft[], msgId: string): OpDraft[] {
  return ops.map((o) => (o.kind === 'create' && (o.entity === 'transaction' || o.entity === 'assetEvent' || o.entity === 'ledgerEntry' || o.entity === 'purchaseLine') ? { ...o, fields: { ...o.fields, sourceMessageId: msgId } } : o));
}

/** 確認寫入：驗證欄位並產生 Mutation；缺必要欄位回傳 { field, error } */
export function confirmCard(s: SyncState, c: Card, msgId: string): { mutation: Mutation; result: { text: string; href: string } } | { field: keyof CardFields; error: string } {
  const f = c.fields;
  const q = num(f.quantity);
  const amount = num(f.amount);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { field: 'date', error: '日期格式應為 YYYY-MM-DD' };
  if (amount != null && !(amount > 0)) return { field: 'amount', error: '金額需大於 0' };

  if (c.kind === 'expiry') {
    const it = matchItem(s, f.item, 'Consumable');
    if (!it) return { field: 'item', error: `家裡沒有登記「${f.item}」` };
    const batches = batchViews(s, it.id).filter((b) => b.remaining > 0);
    if (!batches.length) return { field: 'item', error: `「${it.name}」目前沒有庫存，入庫時再填效期` };
    // 先補沒有效期的批次（最早入庫的），都有效期時更新最新一批
    const target = batches.filter((b) => !b.expiryDate).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? [...batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const ops: OpDraft[] = [...mutations.updateBatch(target.id, { expiryDate: f.date }).ops];
    if (!it.trackExpiry) ops.push(...mutations.updateItem(it, { trackExpiry: true }).ops);
    return { mutation: { label: `補「${it.name}」效期`, ops: tagSource(ops, msgId) }, result: { text: `已補上「${it.name}」效期 ${f.date.replace(/-/g, '/')}`, href: `/item/${it.id}` } };
  }

  if (c.kind === 'asset_event') {
    const it = matchItem(s, f.item, 'Asset');
    if (!it?.asset) return { field: 'item', error: `找不到設備「${f.item}」` };
    const m = mutations.assetEvent(s, it.asset, { type: f.eventType === 'repair' ? 'Repair' : 'Maintenance', eventDate: f.date, description: f.note.trim(), cost: amount });
    if (typeof m === 'string') return { field: 'item', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已記錄「${it.name}」${f.eventType === 'repair' ? '維修' : '保養'}`, href: `/asset/${it.id}` } };
  }

  if (!f.item.trim()) return { field: 'item', error: '請輸入物品' };
  if (!(q != null && q > 0)) return { field: 'quantity', error: '數量需大於 0' };
  const it = matchItem(s, f.item, 'Consumable');

  if (c.kind === 'purchase') {
    if (amount == null) return { field: 'amount', error: '請輸入金額' };
    const pending = it ? liveRows<ShoppingRow>(s, 'shopping').find((r) => r.status === 'Pending' && r.itemId === it.id) : undefined;
    const m = mutations.purchase(s, { date: f.date, store: f.store.trim(), paymentMethod: 'Cash', ownerUserId: null, total: amount, lines: [{ itemId: it?.id ?? null, freeText: it ? null : f.item.trim(), quantity: q, unit: f.unit || it?.baseUnit || '個', amount, shoppingListItemId: pending?.id ?? null }], source: 'Assistant' });
    if (typeof m === 'string') return { field: m.includes('單位') ? 'unit' : 'item', error: m };
    return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已記錄採購「${it?.name ?? f.item.trim()}」${formatNtd(amount)}`, href: `/purchase/${m.purchaseId}` } };
  }

  if (!it) return { field: 'item', error: `家裡沒有登記「${f.item}」` };
  const base = toBase(q, it.baseUnit, it.conversions, f.unit || it.baseUnit);
  const m = c.kind === 'consume' && base != null && base >= it.stock - 1e-9
    ? mutations.markUsedUp(s, it, { amount: 'all', date: f.date })
    : mutations.transaction(s, it, { type: c.kind === 'consume' ? 'Use' : 'Discard', quantity: q, unit: f.unit || it.baseUnit, reason: c.kind === 'discard' ? '過期或損壞' : null, occurredOn: f.date });
  if (typeof m === 'string') return { field: m.includes('單位') ? 'unit' : 'quantity', error: m };
  return { mutation: { ...m, ops: tagSource(m.ops, msgId) }, result: { text: `已${c.kind === 'consume' ? '扣除' : '丟棄'}「${it.name}」${q} ${f.unit || it.baseUnit}`, href: `/item/${it.id}` } };
}

/** 照片辨識結果 → 回覆：收據開啟採購單、效期產生補效期卡片、商品給快速回覆 */
export function photoReply(s: SyncState, r: PhotoResult, today: string): Pick<ChatMessage, 'text' | 'card' | 'receipt' | 'quick'> {
  const blank: CardFields = { item: '', quantity: '', unit: '', amount: '', store: '', date: today, eventType: 'maintenance', note: '' };
  if (r.kind === 'receipt') {
    const n = r.items.length;
    return { text: `讀到一張${r.store ? `「${r.store}」的` : ''}收據${r.date ? `（${r.date.replace(/-/g, '/')}）` : ''}：${n ? `${n} 個品項` : '沒有讀到品項'}${r.total != null ? `，總額 ${formatNtd(r.total)}` : ''}。開啟採購單逐項確認後才會寫入。`, receipt: r };
  }
  if (r.kind === 'expiry') {
    const it = matchItem(s, r.product, 'Consumable');
    return { text: `讀到有效期限 ${r.expiryDate!.replace(/-/g, '/')}${r.product ? `（${r.product}）` : ''}。確認是哪個物品後補上：`, card: { kind: 'expiry', fields: { ...blank, item: it?.name ?? r.product ?? '', date: r.expiryDate! }, state: 'pending' } };
  }
  if (r.kind === 'product' && r.product) {
    const it = matchItem(s, r.product, 'Consumable');
    const name = it?.name ?? r.product;
    return { text: `看起來是「${r.product}」${it ? `，家裡登記為「${it.name}」` : '，家裡還沒有登記'}。要做什麼？`, quick: [`${name}還剩多少`, `${name}用完了`, `買了${name}`] };
  }
  return { text: '看不出是收據、效期標籤或商品，換個角度或拍清楚一點再試試。' };
}
