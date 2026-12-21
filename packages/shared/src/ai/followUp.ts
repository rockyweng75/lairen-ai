/**
 * 追問（缺什麼就問一句，下一句自動補上）：
 * - 說得太短、缺必要欄位時，不直接出空白確認卡，先問「多少錢？」「要打給誰？」並附快速回覆
 * - 只說片段（「午餐」「繳費」「打給」「存錢」「提醒我」「明天」）也先猜意圖再追問，不回「沒有聽懂」
 * - 下一句：先當成這一格的答案；回的是完整的新指令就當新指令；「不用」直接出卡、「算了」取消
 * 只用內建規則，不呼叫任何模型。
 */
import { emptyIntent, type Intent } from './intentCatalog';
import { ruleConfident, ruleParse, type RuleContext } from './intent';
import { LEDGER_WORDS } from './intentRules';
import { BILL_ALIASES, canonicalOf, clean, cnNumber, futureDate, normalize, pickItem, UNITS } from './intentText';

export type AskField = 'item' | 'amount' | 'quantity' | 'title' | 'date' | 'contact' | 'asset' | 'billTitle' | 'billAction';

export interface FollowUp {
  /** 已經聽懂的部分 */
  intent: Intent;
  field: AskField;
  question: string;
  /** 快速回覆 */
  options: string[];
  /** 這一格可以不填（出卡後再補） */
  optional: boolean;
  /** 原本那句話（下一句與它合起來再解析一次） */
  input: string;
}

export interface FollowUpContext { items?: string[]; assets?: string[]; contacts?: string[]; goals?: string[] }

const SKIP = '不用填';
const BILL_OPTIONS = ['電費', '水費', '管理費', '房租'];

/** 只說片段時猜意圖（內建規則判成 unknown 才用） */
export function fragmentIntent(input: string, today: string): Intent | null {
  const t = normalize(input).replace(/[?!。,\s]+$/g, '');
  if (!t || t.length > 10 || /\d/.test(t)) return null;
  if (/^(幫我)?(繳費|繳錢|付帳單|繳帳單)$/.test(t)) return { ...emptyIntent('bill') };
  const bill = canonicalOf(t, BILL_ALIASES);
  if (bill && /^(繳|付)?[^\d]{0,6}$/.test(t) && t.replace(/^(繳|付)/, '').length <= 6) return { ...emptyIntent('bill'), title: bill };
  const contact = t.match(/^(?:幫我)?(打(?:個)?(?:電話)?給?|撥(?:電話)?給?|傳\s*(?:LINE|line|Line|賴|訊息|簡訊)\s*給?|聯絡|打電話)$/);
  if (contact) return { ...emptyIntent('contact_action'), channel: /LINE|line|Line|賴/.test(t) ? 'line' : /訊息|簡訊/.test(t) ? 'sms' : 'call' };
  if (/^(幫我)?(存錢|存一筆|存一點|儲蓄|存)$/.test(t)) return { ...emptyIntent('goal'), goalAction: 'deposit' };
  if (/^(幫我)?(買了|買|記採購)$/.test(t)) return { ...emptyIntent('purchase'), date: today };
  if (/^(幫我)?(記帳|記一筆|花錢|支出)$/.test(t)) return { ...emptyIntent('ledger_entry'), category: 'other', entryType: 'Expense', date: today };
  const date = futureDate(t, today);
  if (/^(幫我)?(提醒我?|記得|別忘了|待辦|新增待辦)$/.test(t.replace(/^(今天|明天|後天|下週.|週.|星期.)/, '')) || (date && /^(今天|明天|後天|大後天|下週.?|週.|星期.|禮拜.|下個?月\d*號?)$/.test(t))) {
    return { ...emptyIntent('todo'), date: date ?? today, repeat: 'None' };
  }
  const led = LEDGER_WORDS.find(([, , re]) => re.test(t));
  if (led && t.length <= 6) return { ...emptyIntent('ledger_entry'), category: led[0], entryType: led[1], title: clean(t), date: today };
  return null;
}

const ask = (intent: Intent, input: string, field: AskField, question: string, options: string[] = [], optional = false): FollowUp => ({ intent, field, question, options: optional ? [...options, SKIP] : options, optional, input });
const firstFew = (list: string[] | undefined, n = 4) => (list ?? []).slice(0, n);

/** 缺必要欄位時要問什麼；不需要問就回 null（照常出卡或回答） */
export function followUpFor(intent: Intent, input: string, ctx: FollowUpContext = {}): FollowUp | null {
  const r = intent;
  switch (r.intent) {
    case 'purchase':
      if (!r.item) return ask(r, input, 'item', '買了什麼？', firstFew(ctx.items));
      if (r.amount == null) return ask(r, input, 'amount', `${r.item}花了多少錢？`, [], true);
      return null;
    case 'consume':
      if (!r.item) return ask(r, input, 'item', '用了什麼？', firstFew(ctx.items));
      if (r.quantity == null && !r.allUsed) return ask(r, input, 'quantity', `${r.item}用了多少？`, ['1', '全部用完']);
      return null;
    case 'discard':
      return r.item ? null : ask(r, input, 'item', '丟掉什麼？', firstFew(ctx.items));
    case 'query_stock':
      return r.item ? null : ask(r, input, 'item', '要查哪一樣東西？', firstFew(ctx.items));
    case 'shopping_add':
      return r.item ? null : ask(r, input, 'item', '要買什麼？', firstFew(ctx.items));
    case 'circle_lend':
      return r.item ? null : ask(r, input, 'item', '借什麼東西？');
    case 'asset_event':
      return r.asset ? null : ask(r, input, 'asset', '是哪一台設備？', firstFew(ctx.assets));
    case 'ledger_entry':
      return r.amount == null ? ask(r, input, 'amount', `${r.title ? `${r.title}` : '這筆'}多少錢？`) : null;
    case 'vehicle_event':
      return r.amount == null && (r.recordType === 'Fuel' || r.recordType === 'Parking' || r.recordType === 'Charge') ? ask(r, input, 'amount', `${r.recordType === 'Fuel' ? '加油' : r.recordType === 'Parking' ? '停車' : '充電'}多少錢？`, [], true) : null;
    case 'plan_event':
      if (!r.title) return ask(r, input, 'title', '要記什麼行程？');
      if (!r.date) return ask(r, input, 'date', `${r.title}是哪一天？`, ['今天', '明天', '後天']);
      return null;
    case 'bill':
      if (!r.title) return ask(r, input, 'billTitle', '繳哪一筆費用？', BILL_OPTIONS);
      if (!r.billAction) return ask(r, input, 'billAction', `${r.title}已經繳了，還是要設定提醒？`, ['已經繳了', '每月提醒']);
      return null;
    case 'contact_action':
      return r.contact ? null : ask(r, input, 'contact', r.channel === 'line' ? '要傳 LINE 給誰？' : r.channel === 'sms' ? '要傳簡訊給誰？' : '要打給誰？', firstFew(ctx.contacts));
    case 'todo':
      return r.title ? null : ask(r, input, 'title', '要提醒什麼？');
    case 'goal':
      if (r.goalAction === 'deposit' && r.amount == null) return ask(r, input, 'amount', `要存多少${ctx.goals?.length === 1 ? `到「${ctx.goals[0]}」` : ''}？`, ['1000', '5000']);
      if (r.goalAction === 'create' && !r.title) return ask(r, input, 'title', '目標叫什麼名字？');
      if (r.goalAction === 'create' && r.amount == null) return ask(r, input, 'amount', `「${r.title}」要存到多少？`);
      return null;
    default:
      return null;
  }
}

export type FollowUpResult =
  | { kind: 'filled'; intent: Intent }
  | { kind: 'skip'; intent: Intent }
  | { kind: 'cancel' }
  | { kind: 'new' };

const amountOnly = (t: string): number | null => {
  const m = t.match(/^(?:NT\$|\$)?\s*(\d+(?:\.\d+)?)\s*(?:元|塊)?(?:錢)?$/);
  return m ? Number(m[1]) : null;
};

/** 用下一句話補上追問的那一格 */
export function fillFollowUp(f: FollowUp, reply: string, ctx: RuleContext & FollowUpContext): FollowUpResult {
  const raw = reply.trim();
  if (/^(算了|取消|不要了|不用了?啦?|沒事)$/.test(raw) && !(f.optional && /^不用/.test(raw))) return { kind: 'cancel' };
  if (/^(不用填|不用|略過|跳過|不知道|不記得|忘了|先不填)$/.test(raw)) return { kind: 'skip', intent: f.intent };
  const t = normalize(raw).replace(/[?!。,\s]+$/g, '');
  const r: Intent = { ...f.intent };
  const items = ctx.items ?? [];

  // 1. 答案的形狀符合這一格（數字、選項、短詞）就直接填
  switch (f.field) {
    case 'amount': {
      const n = amountOnly(t);
      if (n != null) { r.amount = n; return { kind: 'filled', intent: r }; }
      break;
    }
    case 'quantity': {
      if (/^(全部|都|全都)?(用完|用光|沒了)(了)?$|^全部$/.test(t)) { r.allUsed = true; return { kind: 'filled', intent: r }; }
      const m = t.match(new RegExp(`^(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十半]{1,3})\\s*(${UNITS})?$`));
      if (m) { r.quantity = cnNumber(m[1]); if (m[2]) r.unit = m[2]; return { kind: 'filled', intent: r }; }
      break;
    }
    case 'billAction':
      if (/^(已經?)?(繳了|付了|繳完|繳好)|^已繳$/.test(t)) { r.billAction = 'paid'; r.date = r.date ?? ctx.today; return { kind: 'filled', intent: r }; }
      if (/提醒|每個?月|每年|\d+\s*[號日]/.test(t)) { r.billAction = 'remind'; r.repeat = /每年/.test(t) ? 'Yearly' : 'Monthly'; const d = t.match(/(\d{1,2})\s*[號日]/); r.dueDay = d ? Number(d[1]) : r.dueDay ?? null; return { kind: 'filled', intent: r }; }
      break;
    case 'billTitle': {
      const b = canonicalOf(t, BILL_ALIASES) ?? (/^[\p{Script=Han}]{1,5}費$/u.test(t) ? t : null);
      if (b) {
        r.title = b;
        // 原本就說了「繳了」或「每月」：一起補上
        const again = ruleParse(`${f.input} ${b}`, ctx);
        if (again.intent === 'bill' && again.billAction) return { kind: 'filled', intent: { ...again, title: b } };
        return { kind: 'filled', intent: r };
      }
      break;
    }
    case 'date': {
      const d = futureDate(t, ctx.today);
      if (d && t.length <= 8) { r.date = d; return { kind: 'filled', intent: r }; }
      break;
    }
    case 'item': {
      const hit = pickItem(t, items);
      if (hit && !/\d/.test(t) && t.length <= hit.length + 4) { r.item = hit; return { kind: 'filled', intent: r }; }
      break;
    }
    default: break;
  }

  // 2. 下一句本身就是完整的指令：當新指令
  const alone = ruleParse(raw, ctx);
  if (alone.intent !== 'unknown' && ruleConfident(alone)) {
    // 同一種意圖（問「買了什麼？」回「衛生紙 199」）：當成補完整
    if (alone.intent === f.intent.intent) return { kind: 'filled', intent: { ...alone, store: alone.store ?? f.intent.store } };
    return { kind: 'new' };
  }

  // 3. 和原本那句合起來再解析一次（「明天」＋「下午三點看牙醫」→ 行程）
  const merged = ruleParse(`${f.input} ${raw}`, ctx);
  if (merged.intent !== 'unknown' && ruleConfident(merged) && (merged.intent === f.intent.intent || f.intent.intent === 'todo')) return { kind: 'filled', intent: merged };

  // 4. 當成這一格的文字
  const text = clean(t.replace(/^(是|就|叫|給|打給|傳給|要|買了?|用了?)/, ''));
  if (!text || text.length > 20) return { kind: 'new' };
  switch (f.field) {
    case 'item': r.item = pickItem(text, items) ?? text; break;
    case 'asset': r.asset = pick1(text, ctx.assets ?? []) ?? text; break;
    case 'title': r.title = text; break;
    case 'contact': r.contact = text; break;
    case 'billTitle': r.title = text; break;
    default: return { kind: 'new' };
  }
  return { kind: 'filled', intent: r };
}

const pick1 = (t: string, names: string[]) => names.find((n) => n === t) ?? names.find((n) => t.includes(n) || n.includes(t)) ?? null;
