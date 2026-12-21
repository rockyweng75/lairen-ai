/**
 * 家庭通訊錄（#106）：純函式（電話正規化、各通訊軟體連結、驗證、vCard 匯入匯出、名字比對）。
 * 動作一律用系統連結（tel:、sms:、https 網頁連結、mailto:），不需要電話、簡訊或通訊錄權限；
 * tel: 只開撥號畫面、不直接撥出。簡訊只用一般 sms:（擁有者決定不做 RCS）。
 */

export type ContactCategory = 'family' | 'relative' | 'medical' | 'school' | 'repair' | 'property' | 'emergency' | 'other';
export const CONTACT_CATEGORIES: ReadonlyArray<{ key: ContactCategory; label: string }> = [
  { key: 'family', label: '家人' },
  { key: 'relative', label: '親戚' },
  { key: 'medical', label: '醫療' },
  { key: 'school', label: '學校' },
  { key: 'repair', label: '維修' },
  { key: 'property', label: '物業' },
  { key: 'emergency', label: '緊急' },
  { key: 'other', label: '其他' },
];
export const contactCategoryLabel = (k: ContactCategory | string): string => CONTACT_CATEGORIES.find((c) => c.key === k)?.label ?? '其他';

export interface ContactPhone { label?: string; number: string }
export type LinkTarget = 'item' | 'vehicle' | 'plan';
export interface ContactLink { type: LinkTarget; id: string }

/** 聯絡人內容（共用的存明文欄位；私人的整包用個人金鑰加密成 sealed） */
export interface ContactFields {
  name: string;
  category: ContactCategory;
  phones: ContactPhone[];
  line?: string;
  whatsapp?: string;
  telegram?: string;
  messenger?: string;
  email?: string;
  address?: string;
  note?: string;
  /** 緊急聯絡人：今天頁一鍵撥號 */
  emergency?: boolean;
  /** 連結的物品／設備、車輛、行程 */
  links?: ContactLink[];
}

export const EMPTY_CONTACT: ContactFields = { name: '', category: 'other', phones: [] };

// ── 電話 ─────────────────────────────────────────────────

export type PhoneKind = 'mobile' | 'landline' | 'intl' | 'short';
export interface Phone {
  /** 撥號用（E.164；短碼原樣） */
  dial: string;
  /** 顯示用：0912-345-678、(02) 2345-6789、+81 312345678 */
  display: string;
  kind: PhoneKind;
  /** 分機 */
  ext?: string;
}

/** 台灣市話區碼（長的在前） */
const AREA_CODES = ['0836', '0826', '082', '089', '049', '037', '02', '03', '04', '05', '06', '07', '08'];
/** 緊急與常用短碼（110、119、112、113、165、1999…） */
const SHORT = /^(110|112|113|119|165|166|1922|1925|1955|1957|1980|1995|1999)$/;

const group = (s: string) => (s.length > 4 ? `${s.slice(0, s.length - 4)}-${s.slice(-4)}` : s);

/**
 * 電話正規化：接受 0912 345 678、0912-345-678、+886 912 345 678、886912345678、00886-2-2345-6789、
 * (02)2345-6789、02-2345-6789 #123／分機 123、110 等。看不懂回傳 null。
 */
export function normalizePhone(input: string): Phone | null {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (!s) return null;
  let ext: string | undefined;
  const em = s.match(/(?:#|＃|,|;ext=|ext\.?|分機|轉)\s*(\d{1,6})\s*$/i);
  if (em) { ext = em[1]; s = s.slice(0, em.index).trim(); }
  s = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/＋/g, '+');
  if (/[^\d+\s().\-]/.test(s)) return null;
  const plus = s.startsWith('+');
  let d = s.replace(/\D/g, '');
  if (!d) return null;
  if (!plus && SHORT.test(d)) return { dial: d, display: d, kind: 'short', ...(ext ? { ext } : {}) };
  // 國際碼：+886／00886／886 開頭的 9 碼國內號碼
  let national: string | null = null;
  if (plus || d.startsWith('00')) {
    // 台灣的國際冠碼 002、005、006、007、009、019；其他 00 開頭當成 00＋國碼
    if (!plus) d = /^(002|005|006|007|009|019)/.test(d) ? d.slice(3) : d.slice(2);
    if (d.startsWith('886')) national = `0${d.slice(3).replace(/^0/, '')}`;
    else {
      if (d.length < 8 || d.length > 15) return null;
      return { dial: `+${d}`, display: `+${d}`, kind: 'intl', ...(ext ? { ext } : {}) };
    }
  } else if (d.startsWith('886') && (d.length === 12 || d.length === 11)) {
    national = `0${d.slice(3)}`;
  } else {
    national = d;
  }
  if (/^09\d{8}$/.test(national)) {
    return { dial: `+886${national.slice(1)}`, display: `${national.slice(0, 4)}-${national.slice(4, 7)}-${national.slice(7)}`, kind: 'mobile', ...(ext ? { ext } : {}) };
  }
  if (/^0[2-8]\d{6,8}$/.test(national)) {
    const area = AREA_CODES.find((a) => national!.startsWith(a))!;
    const local = national.slice(area.length);
    if (local.length < 5 || local.length > 8) return null;
    return { dial: `+886${national.slice(1)}`, display: `(${area}) ${group(local)}${ext ? ` 分機 ${ext}` : ''}`, kind: 'landline', ...(ext ? { ext } : {}) };
  }
  return null;
}

/** 撥號連結：tel: 只開撥號畫面（不需要 CALL_PHONE）；分機用逗號（等候後撥） */
export function telUrl(input: string): string | null {
  const p = normalizePhone(input);
  return p ? `tel:${p.dial}${p.ext ? `,${p.ext}` : ''}` : null;
}

/** 簡訊連結（一般 sms:，可帶預設內容）；短碼與手機都可，市話不行 */
export function smsUrl(input: string, body?: string): string | null {
  const p = normalizePhone(input);
  if (!p || p.kind === 'landline') return null;
  return `sms:${p.dial}${body ? `?body=${encodeURIComponent(body)}` : ''}`;
}

// ── 通訊軟體 ─────────────────────────────────────────────

const httpsOn = (v: string, hosts: string[]): URL | null => {
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase()) ? u : null;
  } catch {
    return null;
  }
};

/** LINE：ID（abc_123）、官方帳號（@shop）、或 line.me／lin.ee 網址；未安裝時開網頁版 */
export function lineUrl(v: string | undefined | null): string | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  const u = httpsOn(s, ['line.me', 'lin.ee', 'page.line.me']);
  if (u) return u.toString();
  if (/^@[a-z0-9._-]{3,20}$/i.test(s)) return `https://line.me/R/ti/p/${encodeURIComponent(s)}`;
  const id = s.replace(/^~/, '');
  if (/^[a-z0-9._-]{4,20}$/i.test(id)) return `https://line.me/ti/p/~${id}`;
  return null;
}

/** WhatsApp：電話號碼 → wa.me/886912345678（只有數字）；或 wa.me 網址 */
export function whatsappUrl(v: string | undefined | null, text?: string): string | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  const u = httpsOn(s, ['wa.me', 'api.whatsapp.com']);
  if (u) return u.toString();
  const p = normalizePhone(s);
  if (!p || p.kind === 'short') return null;
  return `https://wa.me/${p.dial.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Telegram：使用者名稱（5–32 字，英文開頭）或 t.me 網址 */
export function telegramUrl(v: string | undefined | null): string | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  const u = httpsOn(s, ['t.me', 'telegram.me']);
  if (u) return u.toString();
  const name = s.replace(/^@/, '');
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(name) ? `https://t.me/${name}` : null;
}

/** Messenger：使用者名稱或 m.me 網址 */
export function messengerUrl(v: string | undefined | null): string | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  const u = httpsOn(s, ['m.me']);
  if (u) return u.toString();
  return /^[A-Za-z0-9.]{5,50}$/.test(s) ? `https://m.me/${s}` : null;
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
export function mailtoUrl(v: string | undefined | null): string | null {
  const s = (v ?? '').trim();
  return EMAIL_RE.test(s) ? `mailto:${s}` : null;
}

export type ContactActionKind = 'call' | 'sms' | 'line' | 'whatsapp' | 'telegram' | 'messenger' | 'email';
export interface ContactAction { kind: ContactActionKind; label: string; url: string; a11y: string }
const ACTION_LABEL: Record<ContactActionKind, string> = { call: '撥號', sms: '簡訊', line: 'LINE', whatsapp: 'WhatsApp', telegram: 'Telegram', messenger: 'Messenger', email: 'Email' };

/** 動作圖示列：只列有填、而且格式正確的 */
export function contactActions(c: Pick<ContactFields, 'name' | 'phones' | 'line' | 'whatsapp' | 'telegram' | 'messenger' | 'email'>): ContactAction[] {
  const out: ContactAction[] = [];
  const first = c.phones.find((p) => normalizePhone(p.number));
  const mobile = c.phones.find((p) => smsUrl(p.number));
  if (first) {
    const p = normalizePhone(first.number)!;
    out.push({ kind: 'call', label: ACTION_LABEL.call, url: telUrl(first.number)!, a11y: `撥號給${c.name}，${p.display}` });
  }
  if (mobile) out.push({ kind: 'sms', label: ACTION_LABEL.sms, url: smsUrl(mobile.number)!, a11y: `傳簡訊給${c.name}` });
  const add = (kind: ContactActionKind, url: string | null) => { if (url) out.push({ kind, label: ACTION_LABEL[kind], url, a11y: `用 ${ACTION_LABEL[kind]} 聯絡${c.name}` }); };
  add('line', lineUrl(c.line));
  add('whatsapp', whatsappUrl(c.whatsapp));
  add('telegram', telegramUrl(c.telegram));
  add('messenger', messengerUrl(c.messenger));
  add('email', mailtoUrl(c.email));
  return out;
}

/** 助手「打給／傳 LINE 給」：依管道挑第一個動作（沒有該管道時回 null） */
export function actionFor(actions: ContactAction[], channel: 'call' | 'sms' | 'line' | null | undefined): ContactAction | null {
  const want: ContactActionKind = channel === 'line' ? 'line' : channel === 'sms' ? 'sms' : 'call';
  return actions.find((a) => a.kind === want) ?? null;
}

// ── 驗證與整理 ───────────────────────────────────────────

const MAX = { name: 40, address: 120, note: 300, phones: 5 };

/** 整理輸入（去空白、空字串拿掉、分類預設其他） */
export function cleanContact(f: Partial<ContactFields>): ContactFields {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const cat = CONTACT_CATEGORIES.some((c) => c.key === f.category) ? (f.category as ContactCategory) : 'other';
  const out: ContactFields = {
    name: (f.name ?? '').trim(),
    category: cat,
    phones: (f.phones ?? []).map((p) => ({ ...(str(p.label) ? { label: str(p.label) } : {}), number: (p.number ?? '').trim() })).filter((p) => p.number),
  };
  for (const k of ['line', 'whatsapp', 'telegram', 'messenger', 'email', 'address', 'note'] as const) {
    const v = str(f[k]);
    if (v) out[k] = v;
  }
  if (f.emergency) out.emergency = true;
  const links = (f.links ?? []).filter((l) => l && ['item', 'vehicle', 'plan'].includes(l.type) && typeof l.id === 'string' && l.id);
  if (links.length) out.links = links.filter((l, i) => links.findIndex((x) => x.type === l.type && x.id === l.id) === i);
  return out;
}

/** 驗證（沒有伺服器可擋，在 mutations 內呼叫）；回傳中文錯誤或 null */
export function validateContact(f: ContactFields): string | null {
  if (!f.name) return '請輸入名稱';
  if (f.name.length > MAX.name) return `名稱最多 ${MAX.name} 字`;
  if (f.phones.length > MAX.phones) return `電話最多 ${MAX.phones} 支`;
  for (const p of f.phones) if (!normalizePhone(p.number)) return `看不懂電話「${p.number}」：手機 0912-345-678、市話 02-2345-6789 或 +81 開頭的國際電話`;
  if (f.line && !lineUrl(f.line)) return 'LINE ID 格式不對：4–20 個英數字，官方帳號以 @ 開頭，或貼上 line.me 連結';
  if (f.whatsapp && !whatsappUrl(f.whatsapp)) return 'WhatsApp 請填手機號碼（含國碼更好）或 wa.me 連結';
  if (f.telegram && !telegramUrl(f.telegram)) return 'Telegram 使用者名稱：5–32 個英數字或底線，英文開頭';
  if (f.messenger && !messengerUrl(f.messenger)) return 'Messenger 請填使用者名稱或 m.me 連結';
  if (f.email && !mailtoUrl(f.email)) return 'Email 格式不對';
  if ((f.address ?? '').length > MAX.address) return `地址最多 ${MAX.address} 字`;
  if ((f.note ?? '').length > MAX.note) return `備註最多 ${MAX.note} 字`;
  if (f.emergency && !f.phones.length) return '緊急聯絡人要有電話';
  return null;
}

/** 有沒有任何聯絡方式（家人資料卡沒分享時是空的） */
export const hasContactInfo = (f: Partial<ContactFields>) => !!(f.phones?.length || f.line || f.whatsapp || f.telegram || f.messenger || f.email || f.address);

// ── 搜尋與比對 ───────────────────────────────────────────

/** 搜尋用的字串（名稱、分類、電話各種寫法、帳號、備註） */
export function contactSearchText(f: ContactFields): string {
  const phones = f.phones.flatMap((p) => {
    const n = normalizePhone(p.number);
    return [p.number, p.label ?? '', n?.display ?? '', n?.display.replace(/\D/g, '') ?? ''];
  });
  return [f.name, contactCategoryLabel(f.category), ...phones, f.line, f.telegram, f.messenger, f.email, f.address, f.note].filter(Boolean).join(' ');
}

/** 助手比對名字：完全相同 > 開頭相同 > 包含；去掉「師傅、醫師、老師」等稱謂也試 */
export function matchContactName<T extends { name: string }>(list: T[], query: string): T | null {
  const q = query.trim();
  if (!q) return null;
  const exact = list.find((c) => c.name === q);
  if (exact) return exact;
  const starts = list.find((c) => c.name.startsWith(q) || q.startsWith(c.name));
  if (starts) return starts;
  const inc = list.find((c) => c.name.includes(q) || q.includes(c.name));
  if (inc) return inc;
  // 稱謂的同義說法：說「老媽」也找得到「媽媽」
  const group = CONTACT_ALIASES.find((g) => g.includes(q));
  const alias = group ? list.find((c) => group.includes(c.name)) : undefined;
  if (alias) return alias;
  const bare = q.replace(/(師傅|師父|醫師|醫生|老師|先生|小姐|太太|阿姨|伯伯)$/, '');
  return bare && bare !== q ? list.find((c) => c.name.includes(bare)) ?? null : null;
}

/** 家人稱謂的同義說法（每組互通） */
export const CONTACT_ALIASES: readonly (readonly string[])[] = [
  ['媽媽', '媽', '老媽', '母親', '媽咪', '阿母', '娘'],
  ['爸爸', '爸', '老爸', '父親', '爹地', '阿爸', '把拔'],
  ['老婆', '太太', '妻子', '老婆大人', '另一半'],
  ['老公', '先生', '丈夫', '老公大人'],
  ['阿公', '爺爺', '祖父'],
  ['阿嬤', '奶奶', '祖母', '阿媽'],
  ['哥哥', '哥', '大哥', '老哥'],
  ['姊姊', '姐姐', '姊', '姐', '老姊', '大姊'],
  ['弟弟', '弟', '老弟', '小弟'],
  ['妹妹', '妹', '老妹', '小妹'],
  ['管理室', '管理員', '警衛室', '櫃檯', '物業'],
];

// ── vCard ───────────────────────────────────────────────

const vEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => `\\${m}`);
const vUnesc = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** 匯出／分享為 vCard 3.0（LINE、Telegram 等放 X-SOCIALPROFILE） */
export function toVCard(f: ContactFields): string {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${vEsc(f.name)}`, `N:${vEsc(f.name)};;;;`];
  for (const p of f.phones) {
    const n = normalizePhone(p.number);
    lines.push(`TEL;TYPE=${n?.kind === 'mobile' ? 'CELL' : 'VOICE'}:${n ? n.dial + (n.ext ? `,${n.ext}` : '') : p.number}`);
  }
  if (f.email) lines.push(`EMAIL:${f.email}`);
  if (f.address) lines.push(`ADR:;;${vEsc(f.address)};;;;`);
  if (f.line) lines.push(`X-SOCIALPROFILE;TYPE=line:${lineUrl(f.line) ?? f.line}`);
  if (f.whatsapp) lines.push(`X-SOCIALPROFILE;TYPE=whatsapp:${whatsappUrl(f.whatsapp) ?? f.whatsapp}`);
  if (f.telegram) lines.push(`X-SOCIALPROFILE;TYPE=telegram:${telegramUrl(f.telegram) ?? f.telegram}`);
  if (f.messenger) lines.push(`X-SOCIALPROFILE;TYPE=messenger:${messengerUrl(f.messenger) ?? f.messenger}`);
  if (f.note) lines.push(`NOTE:${vEsc(f.note)}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/** 從網址取回帳號（匯入 vCard 時存帳號，不存整串網址） */
const lastPath = (url: string) => { try { return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '').replace(/^~/, ''); } catch { return url; } };

/**
 * 解析 vCard（2.1／3.0／4.0；可一次多張）。只取名稱、電話、Email、地址、備註與 LINE／Telegram 等；
 * 照片、生日等其他欄位不讀。回傳整理過、但未驗證的內容（由確認面板讓使用者修改後再存）。
 */
export function parseVCard(text: string): ContactFields[] {
  const unfolded = text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1).map((c) => c.split(/END:VCARD/i)[0]);
  const out: ContactFields[] = [];
  for (const card of cards) {
    const f: ContactFields = { name: '', category: 'other', phones: [] };
    let n = '';
    for (const raw of card.split('\n')) {
      const i = raw.indexOf(':');
      if (i < 0) continue;
      const head = raw.slice(0, i).toUpperCase();
      const val = vUnesc(raw.slice(i + 1).trim());
      const prop = head.split(';')[0].replace(/^ITEM\d+\./, '');
      if (prop === 'FN') f.name = val;
      else if (prop === 'N') {
        const [family = '', given = ''] = val.split(';');
        n = /[\u3400-\u9fff]/.test(family + given) ? `${family}${given}` : [given, family].filter(Boolean).join(' ');
      }
      else if (prop === 'TEL') { const num = val.replace(/^tel:/i, ''); if (num) f.phones.push({ number: num }); }
      else if (prop === 'EMAIL' && !f.email) f.email = val;
      else if (prop === 'ADR' && !f.address) f.address = val.split(';').filter(Boolean).join(' ');
      else if (prop === 'NOTE') f.note = val;
      else if (prop === 'X-SOCIALPROFILE' || prop === 'IMPP' || prop === 'URL' || prop.startsWith('X-')) {
        const kind = (head.match(/TYPE=([A-Z]+)/)?.[1] ?? prop).toLowerCase();
        const v = val.replace(/^(x-apple|line|telegram|whatsapp|messenger):/i, '');
        if (/line/.test(kind) || /line\.me|lin\.ee/.test(v)) f.line ??= /^https:/.test(v) && /\/ti\/p\//.test(v) ? lastPath(v) : v;
        else if (/telegram/.test(kind) || /t\.me\//.test(v)) f.telegram ??= /^https:/.test(v) ? lastPath(v) : v;
        else if (/whatsapp/.test(kind) || /wa\.me\//.test(v)) f.whatsapp ??= /^https:/.test(v) ? lastPath(v) : v;
        else if (/messenger|facebook/.test(kind) || /m\.me\//.test(v)) f.messenger ??= /^https:/.test(v) ? lastPath(v) : v;
      }
    }
    if (!f.name) f.name = n;
    const c = cleanContact(f);
    if (c.name || c.phones.length) out.push(c);
  }
  return out.slice(0, 50);
}

/** 文字是不是 vCard（分享進來或貼上時判斷） */
export const looksLikeVCard = (text: string) => /BEGIN:VCARD/i.test(text) && /END:VCARD/i.test(text);
