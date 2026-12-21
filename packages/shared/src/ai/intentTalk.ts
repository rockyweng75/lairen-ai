/**
 * 對話輔助（內建規則，不呼叫模型）：
 * - smallTalk：謝謝、你好、你會做什麼 → 友善回覆，不說「沒有聽懂」
 * - followOn：「那牛奶呢？」「明天呢？」→ 沿用上一句的意圖，只換物品、日期或對象
 * - editCommand：「改成 150」「日期改昨天」→ 修改上一張還沒確認的卡片
 * - cancelCommand：「剛剛那筆取消」
 * - splitCommands：「買了牛奶 65 和雞蛋 80」「午餐 120 晚餐 200」→ 拆成多句，各自確認
 * - spendQuery、listQuery：「這個月花了多少」「什麼快過期」「冰箱有什麼」→ 在手機上算好直接回答
 */
import type { Intent } from './intentCatalog';
import { ruleConfident, ruleParse, type RuleContext } from './intent';
import { clean, cnNumber, futureDate, normalize, pickItem, relDate, UNITS } from './intentText';

export type SmallTalk = 'thanks' | 'hello' | 'help' | 'bye' | 'praise';

export function smallTalk(input: string): SmallTalk | null {
  const t = normalize(input).replace(/[?!。,~～\s]+$/g, '').replace(/^(嗨|hi|Hi|hello|Hello|哈囉|嘿)[,!\s]*$/, '你好');
  if (/^(謝謝|感謝|多謝|謝啦|謝了|thanks?|Thanks?|thx|3Q|3q|感恩)(你|妳|啦|囉)?$/.test(t)) return 'thanks';
  if (/^(謝謝|感謝|多謝)[^\d]{0,8}$/.test(t) && !/買|記|提醒|繳|存/.test(t)) return 'thanks';
  if (/^(你好|您好|早安|午安|晚安|早|安安|在嗎|在不在)(啊|呀)?$/.test(t)) return 'hello';
  if (/^(再見|掰掰|拜拜|bye|Bye|先這樣|沒事了)$/.test(t)) return 'bye';
  if (/^(好棒|很棒|讚|太棒了|厲害|好厲害|做得好|good|Good)$/.test(t)) return 'praise';
  if (/^(你|妳)?(會|能|可以)(做|幫我?做?)?(什麼|哪些|啥)(事)?$|^(怎麼用|使用說明|說明|help|Help|幫助|功能)$/.test(t)) return 'help';
  return null;
}

/** 「那牛奶呢？」「明天呢？」：沿用上一句的意圖 */
export function followOn(prev: Intent, input: string, ctx: RuleContext & { contacts?: string[] }): Intent | null {
  const t = normalize(input).replace(/[?!。\s]+$/g, '');
  const m = t.match(/^(?:那|那麼|還有|換)?\s*(.{1,10}?)\s*(?:呢|勒|咧|怎麼樣|如何)$/);
  if (!m) return null;
  const x = m[1].replace(/^的/, '');
  const next: Intent = { ...prev };
  const date = futureDate(x, ctx.today) ?? relDate(x, ctx.today);
  switch (prev.intent) {
    case 'life_query':
      if (date) { next.date = date; return next; }
      return null;
    case 'query_stock': case 'shopping_add': case 'consume': case 'discard': case 'circle_lend':
      next.item = pickItem(x, ctx.items ?? []) ?? clean(x);
      return next.item ? next : null;
    case 'goal':
      if (prev.goalAction !== 'query') return null;
      next.title = (ctx.goals ?? []).find((g) => g.includes(x) || x.includes(g)) ?? clean(x);
      return next;
    case 'contact_action':
      next.contact = clean(x);
      return next.contact ? next : null;
    case 'navigate':
      return null;
    default:
      return null;
  }
}

export interface CardEdit { amount?: number; quantity?: number; unit?: string; date?: string; title?: string }

/** 「改成 150」「金額改 150」「日期改昨天」「數量改 3 瓶」「應該是 2 包」 */
export function editCommand(input: string, today: string): CardEdit | null {
  const t = normalize(input).replace(/[?!。\s]+$/g, '');
  const head = /^(不對,?|錯了,?|更正,?)?\s*(金額|價錢|價格|錢|數量|日期|時間|名稱|標題)?\s*(改成|改為|改|換成|應該是|其實是|是)\s*/;
  const m = t.match(head);
  if (!m) return null;
  const field = m[2] ?? '';
  const v = t.slice(m[0].length).trim();
  if (!v) return null;
  if (/日期|時間/.test(field) || (!field && /^(今天|昨天|前天|大前天|明天|後天|\d{1,2}[/月]\d{1,2}[日號]?)$/.test(v))) {
    const d = relDate(v, today) ?? futureDate(v, today);
    return d ? { date: d } : null;
  }
  const q = v.match(new RegExp(`^(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})$`));
  if (q && (field === '數量' || !field)) return { quantity: cnNumber(q[1]) ?? undefined, unit: q[2] };
  const a = v.match(/^(?:NT\$|\$)?\s*(\d+(?:\.\d+)?)\s*(?:元|塊)?$/);
  if (a && field !== '數量' && field !== '名稱' && field !== '標題') return { amount: Number(a[1]) };
  if (a && field === '數量') return { quantity: Number(a[1]) };
  if (/名稱|標題/.test(field) && v.length <= 20) return { title: v };
  return null;
}

/** 「剛剛那筆取消」「不要了」「上一筆刪掉」 */
export function cancelCommand(input: string): boolean {
  const t = normalize(input).replace(/[?!。\s]+$/g, '');
  return /^(剛剛|剛才|上一)(那)?(筆|張|個)?(不要了|取消|刪掉|刪除|作廢)$|^(取消|刪掉|刪除)(剛剛|剛才|上一)(那)?(筆|張|個)?$/.test(t);
}

const DATE_HEAD = /^(今天|昨天|前天|大前天|剛剛|剛才|\d{1,2}[/月]\d{1,2}[日號]?)\s*/;
const VERB_HEAD = /^((?:在\S{1,6}?)?(?:記得買|要買|幫我買|買了|買|用完了?|用了|丟掉|丟了))/;
const VERB_TAIL = /(用完了|用完|快用完了|快沒了|都用完了|過期了|壞掉了?|丟掉了?)$/;

/** 「買了牛奶 65 和雞蛋 80」→ 兩句；每句都要有把握才拆，不然回傳原句 */
export function splitCommands(input: string, ctx: RuleContext): string[] {
  const t = normalize(input);
  let parts = t.split(/\s*(?:和|跟|還有|以及|另外|;|；|,)\s*/).filter(Boolean);
  // 「午餐 120 晚餐 200」「早餐80午餐120」：金額後面接著下一個說明
  if (parts.length === 1) parts = t.split(/(?<=\d)\s*(?:元|塊)?\s*(?=[\p{Script=Han}])/u).filter(Boolean);
  if (parts.length < 2 || parts.length > 5) return [input];
  const date = parts[0].match(DATE_HEAD)?.[1] ?? null;
  const verb = parts[0].replace(DATE_HEAD, '').match(VERB_HEAD)?.[1] ?? null;
  const tail = parts[parts.length - 1].match(VERB_TAIL)?.[1] ?? null;
  const out = parts.map((p, i) => {
    let s = p;
    if (i > 0 && verb && !VERB_HEAD.test(s.replace(DATE_HEAD, ''))) s = `${verb}${s}`;
    if (i < parts.length - 1 && tail && !VERB_TAIL.test(s) && !verb) s = `${s}${tail}`;
    if (i > 0 && date && !DATE_HEAD.test(s)) s = `${date} ${s}`;
    return s;
  });
  const parsed = out.map((s) => ruleParse(s, ctx));
  if (!parsed.every((r) => r.intent !== 'unknown' && r.intent !== 'navigate' && ruleConfident(r))) return [input];
  // 同一種意圖才拆（避免把一句話的說明拆壞）
  if (new Set(parsed.map((r) => r.intent)).size !== 1) return [input];
  return out;
}

export type SpendRange = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'year';
export interface SpendQuery { range: SpendRange; type: 'Expense' | 'Income' }

/** 「這個月花了多少」「今天支出」「上個月收入多少」 */
export function spendQuery(input: string): SpendQuery | null {
  const t = normalize(input);
  if (!/(花了?|花掉|花費|支出|開銷|收入|賺了|進帳|收支).{0,4}(多少|幾|\?|$)/.test(t) || /買了|\d/.test(t)) return null;
  if (/還剩|存了|目標|預算/.test(t)) return null;
  const range: SpendRange = /昨天/.test(t) ? 'yesterday' : /今天|今日/.test(t) ? 'today' : /這週|本週|這個?禮拜|這星期/.test(t) ? 'week' : /上個?月/.test(t) ? 'lastMonth' : /今年|本年/.test(t) ? 'year' : 'month';
  return { range, type: /收入|賺了|進帳/.test(t) ? 'Income' : 'Expense' };
}

export function spendRange(range: SpendRange, today: string): { from: string; to: string; label: string } {
  const [y, m] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const dt = new Date(`${today}T00:00:00Z`);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  switch (range) {
    case 'today': return { from: today, to: today, label: '今天' };
    case 'yesterday': { const d = new Date(dt); d.setUTCDate(d.getUTCDate() - 1); return { from: iso(d), to: iso(d), label: '昨天' }; }
    case 'week': { const d = new Date(dt); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return { from: iso(d), to: today, label: '這週' }; }
    case 'lastMonth': { const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1; const last = new Date(Date.UTC(py, pm, 0)).getUTCDate(); return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(last)}`, label: '上個月' }; }
    case 'year': return { from: `${y}-01-01`, to: today, label: '今年' };
    default: return { from: `${y}-${pad(m)}-01`, to: today, label: '這個月' };
  }
}

export type ListQuery = { kind: 'expiring' } | { kind: 'low' } | { kind: 'location'; place: string };

/** 「什麼快過期」「什麼快用完」「冰箱有什麼」 */
export function listQuery(input: string): ListQuery | null {
  const t = normalize(input).replace(/[?!。\s]+$/g, '');
  if (!/什麼|哪些|有沒有|清單/.test(t)) return null;
  if (/(快|要|即將)(過期|到期)|過期了/.test(t) && !/保固/.test(t)) return { kind: 'expiring' };
  if (/(快|要)(用完|沒了|不夠)|該補貨|要補貨|庫存不足/.test(t)) return { kind: 'low' };
  const place = t.match(/^(?:家裡的?)?(冰箱|冷凍庫|冷藏|櫃子|儲藏室|倉庫|浴室|廚房|陽台|抽屜|[\p{Script=Han}]{1,6}?(?:櫃|箱|架|室|間|房))(?:裡|裡面|內)?(?:面)?(?:還)?(?:有|放了?|放著)(?:什麼|哪些|些什麼)/u)?.[1];
  return place ? { kind: 'location', place } : null;
}
