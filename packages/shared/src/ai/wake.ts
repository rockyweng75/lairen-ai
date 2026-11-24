/**
 * 喚醒詞「來人啊」「來人 AI」：比對語音辨識的文字（手機內建辨識，可能是繁體、簡體、同音字或拼音）。
 * 只認句首（前面可以有「喂」「欸」「嘿」），避免「今天沒有來人」這類句子誤觸。
 * 喚醒詞後面接的話直接當指令：「來人啊，衛生紙剩兩包」→ command「衛生紙剩兩包」。
 */
export interface WakeMatch {
  /** 喚醒詞後面的指令（沒有則為空字串，App 進入接續聆聽） */
  command: string;
}

/** 喚醒後沒說指令時，等待接續指令的秒數 */
export const WAKE_FOLLOW_UP_MS = 5000;

// 辨識常見的同音／近音字：來／来／萊／莱／賴／赖 + 人／仁／任
const LAI = '[來来萊莱賴赖徠]';
const REN = '[人仁任]';
const FILLER = '(?:喂|餵|欸|誒|嘿|嗨|hey|hi)?';
// 喚醒詞後的語助詞或「AI」（辨識成「愛」「欸哀」「A I」）
const TAIL = '(?:[啊阿呀哪吶喔哦耶欸]|ai|愛|艾|哀)*';
const PUNCT_CHARS = '\\s，,。.！!？?、~～：:;；「」"\'…\\-';
const PUNCT = new RegExp(`[${PUNCT_CHARS}]+`, 'g');
const IS_PUNCT = new RegExp(`^[${PUNCT_CHARS}]$`);
const ZH = new RegExp(`^${FILLER}${LAI}${REN}${TAIL}`);
const PINYIN = new RegExp(`^${FILLER}lai ?ren${TAIL}`);

/** 去空白、標點、轉小寫 */
const squash = (s: string) => s.toLowerCase().replace(PUNCT, '');

export function matchWakeWord(text: string): WakeMatch | null {
  const raw = text.trim();
  const flat = squash(raw);
  const m = ZH.exec(flat) ?? PINYIN.exec(flat);
  if (!m) return null;
  return { command: afterPrefix(raw, m[0]) };
}

/** 從原句切掉喚醒詞：逐字吃掉原句直到對完 prefix（略過標點），保留指令裡原本的空白 */
function afterPrefix(raw: string, prefix: string): string {
  let i = 0;
  let k = 0;
  while (i < raw.length && k < prefix.length) {
    const ch = raw[i].toLowerCase();
    if (ch === prefix[k]) k++;
    else if (!IS_PUNCT.test(ch)) break;
    i++;
  }
  return raw.slice(i).replace(new RegExp(`^[${PUNCT_CHARS}]+`), '').trim();
}

/** 句子是不是只有語助詞或標點（接續聆聽時忽略「嗯」「好」這類雜音） */
export const isFillerOnly = (text: string): boolean => /^[嗯恩喔哦啊阿欸誒呃]*$/.test(squash(text));
