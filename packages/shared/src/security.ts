/**
 * 安全工具（#57）：遮罩（redact）、私有網段判斷、網址政策、自備金鑰主機白名單、邀請期限。
 * 純函式、沒有平台相依；App、中繼與之後的回報問題（#55）共用。
 */

// ── 1. redact ────────────────────────────────────────────

export type RedactKind = 'apiKey' | 'token' | 'privateKey' | 'invite' | 'invoice' | 'email' | 'phone' | 'account' | 'amount';

const RULES: Array<{ kind: RedactKind; re: RegExp; keep?: (m: string, ...g: string[]) => string }> = [
  // PEM 私鑰區塊（整段）
  { kind: 'privateKey', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  // 邀請與備份碼（內含家庭金鑰）
  { kind: 'invite', re: /homeinv(?:bak)?1:[A-Za-z0-9_\-+/=]+/g },
  // Authorization: Bearer xxx
  { kind: 'token', re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, keep: (_m, scheme) => `${scheme} [已遮蔽:token]` },
  // JWT（三段 base64url，以 eyJ 開頭）
  { kind: 'token', re: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g },
  // OpenAI／Anthropic／OpenRouter 等 sk- 開頭金鑰
  { kind: 'apiKey', re: /\bsk-[A-Za-z0-9_-]{8,}/g },
  // Google API 金鑰
  { kind: 'apiKey', re: /\bAIza[0-9A-Za-z_-]{20,}/g },
  // GitHub、Slack 等常見權杖
  { kind: 'token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})/g },
  // 網址或 JSON 裡的 token=／key=／apikey=／secret=／password=（#93 加 client_secret／clientSecret：TDX 與分享的金鑰）
  { kind: 'token', re: /\b(access_token|refresh_token|id_token|client[_-]?secret|token|api[_-]?key|apikey|key|secret|password|pair|code)(["']?\s*[=:]\s*["']?)([^\s"'&,}]{6,})/gi, keep: (_m, k, sep) => `${k}${sep}[已遮蔽:token]` },
  // 40 字以上的 base64url／hex 長字串（金鑰、權杖、配對碼）
  { kind: 'token', re: /\b[A-Za-z0-9_-]{40,}={0,2}/g },
  // 20～39 字、同時有大寫、小寫與數字的 base64url（同步權杖 24 bytes＝32 字等隨機值；UUID、hex id 沒有大寫不會被遮，#86）
  { kind: 'token', re: /(^|[^A-Za-z0-9_-])((?=[A-Za-z0-9_-]{0,38}[A-Z])(?=[A-Za-z0-9_-]{0,38}[a-z])(?=[A-Za-z0-9_-]{0,38}\d)[A-Za-z0-9_-]{20,39})(?![A-Za-z0-9_=-])/g, keep: (_m, pre) => `${pre}[已遮蔽:token]` },
  // #106 通訊錄的動作連結：tel:／sms:、LINE／WhatsApp／Telegram／Messenger 網址（含帳號或電話）
  { kind: 'phone', re: /\b(?:tel|sms):[+\d][\d,;=+-]*(?:\?[^\s"']*)?/gi },
  { kind: 'account', re: /\b(?:https?:\/\/)?(?:wa\.me|t\.me|telegram\.me|m\.me|lin\.ee|line\.me\/(?:R\/)?ti\/p)\/[^\s"'<>)]+/gi },
  // Email
  { kind: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  // 電子發票號碼：兩個英文字母＋8 位數字（可有連字號）
  { kind: 'invoice', re: /\b[A-Z]{2}-?\d{8}\b/g },
  // 台灣電話：手機 09xx-xxx-xxx、+886、市話 (02)xxxx-xxxx、02-xxxx-xxxx
  { kind: 'phone', re: /(?:\+886[\s-]?9\d{2}|\b09\d{2})[\s-]?\d{3}[\s-]?\d{3}\b/g },
  { kind: 'phone', re: /(?:\(0\d{1,2}\)\s?|\b0\d{1,2}-)\d{3,4}-?\d{4}\b/g },
  // #106 沒有分隔的市話、+886 市話、wa.me 格式的 8869xxxxxxxx
  { kind: 'phone', re: /\+886[\s-]?[2-8][\s-]?\d{3,4}[\s-]?\d{4}\b/g },
  { kind: 'phone', re: /\b(?:0[2-8]\d{7,8}|8869\d{8})\b/g },
  // 金額：NT$ 1,280、$1280、1,280 元
  { kind: 'amount', re: /(?:NT\$|NTD|\$)\s?\d[\d,]*(?:\.\d+)?/gi },
  { kind: 'amount', re: /\d[\d,]*(?:\.\d+)?\s?(?:元|塊)/g },
];

/**
 * 遮罩機密與個資：API 金鑰、權杖、私鑰、邀請／備份碼、發票號碼、Email、電話、金額。
 * 用在 console、錯誤擷取（#55 回報）、通知內容；寧可多遮。
 */
export function redact(input: unknown, opts: { keep?: RedactKind[] } = {}): string {
  let s = typeof input === 'string' ? input : input instanceof Error ? `${input.name}: ${input.message}` : safeString(input);
  for (const r of RULES) {
    if (opts.keep?.includes(r.kind)) continue;
    s = s.replace(r.re, (m: string, ...g: string[]) => (r.keep ? r.keep(m, ...g) : `[已遮蔽:${r.kind}]`));
  }
  return s;
}

function safeString(v: unknown): string {
  if (v === undefined) return 'undefined';
  try { return typeof v === 'object' ? JSON.stringify(v) : String(v); } catch { return String(v); }
}

/** 畫面上只顯示末 4 碼：`sk-…a1b2`；太短的全部遮住 */
export function maskSecret(key: string): string {
  const k = key.trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  const prefix = /^(sk-ant-|sk-or-|sk-|AIza|gsk_|Bearer )/.exec(k)?.[0] ?? '';
  return `${prefix}…${k.slice(-4)}`;
}

// ── 2. 私有網段 ──────────────────────────────────────────

/**
 * 是否為私有網段（家用網路）：10/8、172.16/12、192.168/16、127/8、::1、localhost。
 * 主機名稱（nas.local 等）不算——DNS 可以被改到公網；169.254、100.64（CGNAT）也不算。
 */
export function isPrivateHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost') return true;
  if (h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((x) => x > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

// ── 3. 網址政策 ──────────────────────────────────────────

export type UrlPolicy =
  | { ok: true; url: URL; plaintext: false }
  | { ok: true; url: URL; plaintext: true; warning: string }
  | { ok: false; reason: string };

/**
 * 只允許 HTTPS；http:// 只限私有網段，並回傳要給使用者確認的警告。
 * purpose：key＝送自備金鑰（警告金鑰會明文傳送）；sync＝同步中繼（警告同步權杖）。
 */
export function checkUrlPolicy(raw: string, purpose: 'key' | 'sync'): UrlPolicy {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return { ok: false, reason: '網址格式不正確' }; }
  if (url.username || url.password) return { ok: false, reason: '網址不能包含帳號密碼' };
  if (url.protocol === 'https:') return { ok: true, url, plaintext: false };
  if (url.protocol !== 'http:') return { ok: false, reason: '網址需以 https:// 開頭' };
  if (!isPrivateHost(url.hostname)) return { ok: false, reason: 'http:// 只能用在家裡的網路（192.168.x.x、10.x.x.x 等）；外部服務請用 https://' };
  return {
    ok: true, url, plaintext: true,
    warning: purpose === 'key' ? '這個網址不是 HTTPS，金鑰會以明文在家用網路傳送。' : '這個網址不是 HTTPS。家裡的伺服器更新到 0.4 以上就不會送出同步權杖，同步內容本來就加密；仍建議改用 HTTPS。',
  };
}

// ── 4. 自備金鑰主機白名單 ─────────────────────────────────

/** 主機＋埠（小寫、去掉結尾的點；預設埠省略） */
export function hostOf(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    return `${u.protocol}//${host}${u.port ? `:${u.port}` : ''}`;
  } catch {
    return null;
  }
}

/** 內建服務的固定主機：金鑰只會送到這些地方 */
export const KEY_HOSTS = {
  gemini: 'https://generativelanguage.googleapis.com',
  claude: 'https://api.anthropic.com',
  openai: 'https://api.openai.com',
  tdx: 'https://tdx.transportdata.tw',
  cwa: 'https://opendata.cwa.gov.tw',
  openMeteo: 'https://customer-api.open-meteo.com',
} as const;

/**
 * 金鑰能不能送到這個網址：協定、主機、埠都要完全一樣（不接受子網域、不同埠或 http/https 互換）。
 * boundHost 為 null（舊資料還沒綁定）時一律不送。
 */
export function canSendKey(boundHost: string | null | undefined, requestUrl: string): boolean {
  if (!boundHost) return false;
  const h = hostOf(requestUrl);
  return !!h && h === boundHost;
}

// ── 5. 邀請期限 ──────────────────────────────────────────

/** 家人邀請 QR 有效 15 分鐘；配對碼（加入我的另一台裝置）見 PAIRING_TTL_MS（10 分鐘） */
export const INVITE_QR_TTL_MS = 15 * 60 * 1000;

export type InviteFreshness = 'ok' | 'expired' | 'legacy';

/**
 * exp 沒有＝舊版 App 產生（legacy）：1.0 前先接受（擁有者決定，PR #78），避免家人還沒更新就加不進來。
 * TODO(1.0)：1.0 起 legacy 一律拒收（改回傳 'expired' 並調整測試與 docs/security.md §8.7）。
 * 過了 exp 或 exp 比現在晚太多（被竄改）都算過期 */
export function inviteFreshness(exp: string | undefined, now: number, ttl = INVITE_QR_TTL_MS): InviteFreshness {
  if (!exp) return 'legacy';
  const t = Date.parse(exp);
  if (Number.isNaN(t) || t <= now || t - now > ttl + 60_000) return 'expired';
  return 'ok';
}

/** 倒數文字：「14:05」；0 以下回傳「已過期」 */
export function countdownText(msLeft: number): string {
  if (msLeft <= 0) return '已過期';
  const s = Math.ceil(msLeft / 1000);
  // #59 延長的邀請碼（最長 24 小時）：一小時以上改成「23 小時 59 分」
  if (s >= 3600) return `${Math.floor(s / 3600)} 小時 ${Math.floor((s % 3600) / 60)} 分`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
