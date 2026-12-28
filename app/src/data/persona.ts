import { butlerLine, DEFAULT_PERSONA, formatNtd, ledgerCategory, normalizePersona, percentText, type Intent, type PersonaSettings } from '@home/shared';
import type { Card, ChatMessage } from './assistant';
import { CARD_TITLE } from './assistant';
import { budgetsFor, entryViews } from '../modules/ledger/data';
import { persist } from './persist';
import type { SyncState } from './sync';

/**
 * ＃113 管家語氣（App 端）：設定只存在這台裝置、每位成員各自一份（`persona.<成員>`），不同步、不寫變更紀錄。
 * 開頭句套在助手回覆（內建規則、Gemini Nano、線上模型都一樣）；嚴肅情境不加；Toast 不變。
 */
export const personaKey = (memberId: string | null | undefined) => `persona.${memberId ?? 'device'}`;
export async function loadPersona(memberId: string | null | undefined): Promise<PersonaSettings> {
  return normalizePersona(await persist.read<PersonaSettings>(personaKey(memberId)).catch(() => null));
}
export async function savePersona(memberId: string | null | undefined, p: PersonaSettings): Promise<void> {
  await persist.write(personaKey(memberId), normalizePersona(p));
}
export { DEFAULT_PERSONA };
const CARD_SUMMARY_MAX = 24;

/** 確認卡內容摘要：「午餐 NT$ 150」「加油 NT$ 1,200」「帶小明打疫苗」 */
export function cardSummary(c: Card): string {
  const f = c.fields;
  const n = Number((f.amount ?? '').replace(/,/g, ''));
  const money = f.amount && Number.isFinite(n) && n > 0 ? ` ${formatNtd(n)}` : '';
  const name = ['entry', 'billPaid', 'plan', 'meal', 'billRemind', 'todo', 'goalDeposit', 'goalCreate', 'anniversary'].includes(c.kind) ? (f.title || CARD_TITLE[c.kind]) : c.kind === 'vehicle' ? CARD_TITLE.vehicle : `${CARD_TITLE[c.kind]}「${f.item}」`;
  return `${name}${money}`.slice(0, CARD_SUMMARY_MAX);
}

/**
 * 回覆加上管家開頭句：確認卡、外部指令、查庫存（低庫存）、聽不懂、開畫面。
 * 上鎖、同意送出、錯誤等嚴肅情境不改。回傳新的 text（以及用掉的句子，避免下次重複）。
 */
export function decorateReply(p: PersonaSettings, intent: Intent | null, reply: Pick<ChatMessage, 'text' | 'card' | 'consent' | 'locked' | 'external'> & { lowStock?: { name: string; left: string } }, last: string | null, rand: number): { text: string; line: string | null } {
  // ＃289 手機設定小幫手：給長輩看的，用一般語氣（不加管家開頭句）
  if (reply.consent || reply.locked || intent?.intent === 'phone_check' || intent?.intent === 'read_aloud' || intent?.intent === 'phone_security') return { text: reply.text, line: null };
  let r: { line: string; text: string } | null = null;
  let mode: 'replace' | 'prefix' = 'prefix';
  if (reply.card) {
    r = butlerLine(p, reply.external ? 'external' : 'pending', { x: cardSummary(reply.card) }, { last, rand });
    mode = 'replace';
  } else if (reply.lowStock) {
    r = butlerLine(p, 'lowStock', { x: reply.lowStock.name, n: reply.lowStock.left }, { last, rand });
  } else if (intent?.intent === 'query_stock') {
    r = butlerLine(p, 'stock', {}, { last, rand });
  } else if (intent?.intent === 'unknown') {
    r = butlerLine(p, 'unknown', {}, { last, rand });
  } else if (intent?.intent === 'navigate') {
    r = butlerLine(p, 'answer', {}, { last, rand });
  }
  if (!r || !r.text) return { text: reply.text, line: null };
  // 確認卡：開頭句取代原本的「幫你整理成…」；其他：放在原本的回答前面
  if (mode === 'replace') return { text: r.text, line: r.line };
  const sep = /[，,、]$/.test(r.text) ? '' : intent?.intent === 'unknown' ? '\n' : '';
  return { text: `${r.text}${sep}${reply.text}`, line: r.line };
}

/** 記帳後提醒：分類預算用了八成以上（只看共用帳） */
/** pending：剛確認、還沒反映到 s 的金額 */
export function budgetNotice(p: PersonaSettings, s: SyncState, category: string, month: string, pending = 0): string | null {
  const budget = budgetsFor(s, month)[category];
  if (!budget) return null;
  const spent = entryViews(s, null, () => null).filter((e) => !e.ownerUserId && e.type === 'Expense' && e.category === category && e.date.startsWith(month)).reduce((a, e) => a + (e.amount ?? 0), pending);
  const ratio = spent / budget;
  if (ratio < 0.8) return null;
  return butlerLine(p, 'overBudget', { x: ledgerCategory(category).name, p: percentText(ratio) }, { rand: 0 })?.text ?? null;
}

// ── 設定變更通知（助手設定改了，面板與全頁立即套用） ──
const listeners = new Set<() => void>();
export const onPersonaChange = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export async function updatePersona(memberId: string | null | undefined, p: PersonaSettings): Promise<void> {
  await savePersona(memberId, p);
  listeners.forEach((cb) => cb());
}
