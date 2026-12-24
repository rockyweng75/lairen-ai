import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { gcm } from '@noble/ciphers/aes.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';

/**
 * 親友圈（#95，擁有者決定「加入時交換」）：家庭之間共享物品。
 *
 * - 沒有中央管道：每家把自己標記的物品發布到**自己的**同步管道（自架中繼的圈 namespace、或自己的雲端硬碟檔案），
 *   內容以圈金鑰 AES-256-GCM 加密；加入時雙向交換各家的管道位址與唯讀權杖
 * - 發布內容是一份最新狀態文件（版本遞增），只含標記物品的名稱、狀態、備註與家庭暱稱；不含位置、價格、家計簿
 * - 申請寫在申請者自己的發布內容；同意、借出、歸還寫在物主端（狀態以物主端為準）
 * - 退出或移出：產生新圈金鑰，用留下各家的圈公鑰逐家封裝；移出的家庭解不開新內容
 */

/** 讀取某家發布內容的方式（加入時交換；唯讀） */
export type CircleChannel =
  | { kind: 'relay'; url: string; household: string; token: string }
  | { kind: 'gdrive'; fileId: string };

export interface CircleMemberInfo {
  household: string;
  nick: string;
  /** null＝這家沒有同步管道（只能瀏覽） */
  channel: CircleChannel | null;
  /** 這家在這個圈的 X25519 公鑰（換圈金鑰時封裝用） */
  pub: string;
  joinedAt: string;
}

export type CircleMode = 'lend' | 'give' | 'want' | 'groupbuy';
export const CIRCLE_MODE_LABEL: Record<CircleMode, string> = { lend: '可借', give: '可送', want: '徵求', groupbuy: '合購' };
/** 開放的種類：只有可借（贈送、徵求、合購擁有者 2026-12-13 決定不做；型別保留以相容舊資料） */
export const CIRCLE_MODES_READY: CircleMode[] = ['lend'];

export type LoanStatus = 'requested' | 'approved' | 'declined' | 'lent' | 'returned' | 'cancelled';
export const LOAN_STATUS_LABEL: Record<LoanStatus, string> = { requested: '已申請', approved: '已同意', declined: '已婉拒', lent: '借出中', returned: '已歸還', cancelled: '已取消' };

/** 發布的物品（只有這些欄位） */
export interface CircleItem {
  id: string;
  name: string;
  mode: CircleMode;
  status: 'available' | 'lent';
  note?: string;
  /** 借出中：借給哪一家、預計歸還日 */
  borrower?: string;
  dueDate?: string | null;
}

/** 申請（寫在申請者自己的發布內容） */
export interface CircleRequest {
  id: string;
  /** 物主家庭 */
  to: string;
  item: string;
  kind: 'borrow';
  status: 'requested' | 'cancelled';
  dueDate?: string | null;
  message?: string;
  at: string;
}

/** 物主端的回覆（由物主的借出紀錄產生） */
export interface CircleReplyRow {
  request: string;
  /** 申請的家庭 */
  from: string;
  item: string;
  status: LoanStatus;
  dueDate?: string | null;
  at: string;
}

export interface CircleFeed {
  v: 1;
  circle: string;
  household: string;
  nick: string;
  version: number;
  epoch: number;
  items: CircleItem[];
  requests: CircleRequest[];
  replies: CircleReplyRow[];
  /** 轉發的成員名單（新成員由邀請者轉發給其他家庭） */
  members: CircleMemberInfo[];
  /** 這家已退出 */
  left?: boolean;
  /** 這家自己換了唯讀權杖（換圈金鑰後）：新的讀取方式 */
  channel?: CircleChannel | null;
}

/** 換圈金鑰：逐家封裝（外層，不在加密內容裡） */
export interface CircleRekey {
  epoch: number;
  /** 被移出或退出的家庭 */
  removed: string[];
  from: string;
  fromPub: string;
  grants: Array<{ household: string; pub: string; sealed: string }>;
}

/** 放在管道上的文件 */
export interface CircleEnvelope {
  v: 1;
  circle: string;
  household: string;
  epoch: number;
  version: number;
  data: string;
  rekey?: CircleRekey[];
}

/** 這台上的圈金鑰環 */
export interface CircleKeyRing { epoch: number; keys: Record<number, string> }

const feedAad = (e: Pick<CircleEnvelope, 'circle' | 'household' | 'epoch' | 'version'>) => utf8ToBytes(`circlefeed|${e.circle}|${e.household}|${e.epoch}|${e.version}`);

export function sealFeed(ring: CircleKeyRing, feed: CircleFeed, rekey: CircleRekey[] = [], random: RandomBytes = defaultRandom): CircleEnvelope {
  const key = ring.keys[ring.epoch];
  if (!key) throw new Error('沒有圈金鑰');
  const head = { circle: feed.circle, household: feed.household, epoch: ring.epoch, version: feed.version };
  const nonce = random(12);
  const ct = gcm(fromBase64Url(key), nonce, feedAad(head)).encrypt(utf8ToBytes(JSON.stringify({ ...feed, epoch: ring.epoch })));
  const out = new Uint8Array(12 + ct.length);
  out.set(nonce, 0);
  out.set(ct, 12);
  return { v: 1, ...head, data: toBase64Url(out), ...(rekey.length ? { rekey } : {}) };
}

/** 解開某家的發布內容；圈、家庭、版本與外層不一致或解不開時丟錯 */
export function openFeed(ring: CircleKeyRing, env: CircleEnvelope, expect: { circle: string; household: string }): CircleFeed {
  if (env.v !== 1 || env.circle !== expect.circle || env.household !== expect.household) throw new Error('不是這個圈或這一家的內容');
  const key = ring.keys[env.epoch];
  if (!key) throw new Error('沒有這個版本的圈金鑰');
  const b = fromBase64Url(env.data);
  if (b.length < 28) throw new Error('密文長度不正確');
  const feed = JSON.parse(bytesToUtf8(gcm(fromBase64Url(key), b.slice(0, 12), feedAad(env)).decrypt(b.slice(12)))) as CircleFeed;
  if (feed.circle !== env.circle || feed.household !== env.household || feed.version !== env.version) throw new Error('內容不一致');
  return feed;
}

// ── 換圈金鑰（逐家封裝） ──
const REKEY_INFO = utf8ToBytes('homeinv-circle-rekey-v1');
const rekeyAad = (circle: string, epoch: number, to: string, toPub: string, from: string, fromPub: string) => utf8ToBytes(`circlekey|${circle}|${epoch}|${to}|${toPub}|${from}|${fromPub}`);
function derive(a: Uint8Array, b: Uint8Array, ephPub: Uint8Array, rPub: Uint8Array, sPub: Uint8Array) {
  const ikm = new Uint8Array(64); ikm.set(a, 0); ikm.set(b, 32);
  const salt = new Uint8Array(96); salt.set(ephPub, 0); salt.set(rPub, 32); salt.set(sPub, 64);
  return hkdf(sha256, ikm, salt, REKEY_INFO, 32);
}

export function generateCircleKeyPair(random: RandomBytes = defaultRandom) {
  const priv = random(32);
  return { privateKey: toBase64Url(priv), publicKey: toBase64Url(x25519.getPublicKey(priv)) };
}

/** 產生新圈金鑰，逐家封裝給留下的家庭（含自己，App 重開時可取回） */
export function planCircleRekey(input: {
  circle: string;
  me: { household: string; privateKey: string; publicKey: string };
  epoch: number;
  members: CircleMemberInfo[];
  remove: string[];
  random?: RandomBytes;
}): { key: string; rekey: CircleRekey } {
  const random = input.random ?? defaultRandom;
  const epoch = input.epoch + 1;
  const key = toBase64Url(random(32));
  const keep = input.members.filter((m) => !input.remove.includes(m.household) && m.household !== input.me.household);
  const grants = [...keep, { household: input.me.household, pub: input.me.publicKey }].map((m) => {
    const eph = random(32);
    const ephPub = x25519.getPublicKey(eph);
    const rPub = fromBase64Url(m.pub);
    const k = derive(x25519.getSharedSecret(eph, rPub), x25519.getSharedSecret(fromBase64Url(input.me.privateKey), rPub), ephPub, rPub, fromBase64Url(input.me.publicKey));
    const nonce = random(12);
    const ct = gcm(k, nonce, rekeyAad(input.circle, epoch, m.household, m.pub, input.me.household, input.me.publicKey)).encrypt(utf8ToBytes(JSON.stringify({ circle: input.circle, epoch, key })));
    const out = new Uint8Array(44 + ct.length); out.set(ephPub, 0); out.set(nonce, 32); out.set(ct, 44);
    return { household: m.household, pub: m.pub, sealed: toBase64Url(out) };
  });
  return { key, rekey: { epoch, removed: [...input.remove], from: input.me.household, fromPub: input.me.publicKey, grants } };
}

/** 收下給自己的新圈金鑰；寄件家庭必須是目前成員且公鑰一致、沒有被移出 */
export function openCircleRekey(input: { circle: string; me: { household: string; privateKey: string }; rekey: CircleRekey; members: CircleMemberInfo[] }): string | null {
  const { rekey, me } = input;
  const sender = input.members.find((m) => m.household === rekey.from);
  if (rekey.from !== me.household && (!sender || sender.pub !== rekey.fromPub)) return null;
  if (rekey.removed.includes(me.household)) return null;
  const g = rekey.grants.find((x) => x.household === me.household);
  if (!g) return null;
  try {
    const priv = fromBase64Url(me.privateKey);
    const rPub = x25519.getPublicKey(priv);
    if (toBase64Url(rPub) !== g.pub) return null;
    const b = fromBase64Url(g.sealed);
    const ephPub = b.slice(0, 32);
    const k = derive(x25519.getSharedSecret(priv, ephPub), x25519.getSharedSecret(priv, fromBase64Url(rekey.fromPub)), ephPub, rPub, fromBase64Url(rekey.fromPub));
    const p = JSON.parse(bytesToUtf8(gcm(k, b.slice(32, 44), rekeyAad(input.circle, rekey.epoch, me.household, g.pub, rekey.from, rekey.fromPub)).decrypt(b.slice(44)))) as { circle: string; epoch: number; key: string };
    return p.circle === input.circle && p.epoch === rekey.epoch ? p.key : null;
  } catch {
    return null;
  }
}

// ── 邀請與回覆（homeinv1: 新類型） ──
const PREFIX = 'homeinv1:';
export const CIRCLE_INVITE_TTL_MS = 15 * 60 * 1000;

export interface CircleInvite {
  v: 1;
  type: 'circle';
  circle: string;
  name: string;
  key: string;
  epoch: number;
  from: CircleMemberInfo;
  members: CircleMemberInfo[];
  exp: string;
  nonce: string;
}
export interface CircleReplyCode {
  v: 1;
  type: 'circleReply';
  circle: string;
  nonce: string;
  /** 以圈金鑰加密的 CircleMemberInfo（AAD 綁圈 id、nonce） */
  sealed: string;
}

const encode = (o: unknown) => PREFIX + toBase64Url(utf8ToBytes(JSON.stringify(o)));
function decode(text: string): Record<string, unknown> | null {
  const s = text.trim();
  const i = s.indexOf(PREFIX);
  if (i < 0) return null;
  try {
    return JSON.parse(bytesToUtf8(fromBase64Url(s.slice(i + PREFIX.length).split(/[\s"'<>]/)[0]))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const encodeCircleInvite = (p: CircleInvite) => encode(p);
export function decodeCircleInvite(text: string, now = Date.now()): CircleInvite | string {
  const p = decode(text) as CircleInvite | null;
  if (!p || p.v !== 1 || p.type !== 'circle' || !p.circle || !p.key || !p.from?.household) return '這不是親友圈邀請';
  const exp = Date.parse(p.exp);
  if (!Number.isFinite(exp) || exp < now || exp > now + CIRCLE_INVITE_TTL_MS + 60_000) return '邀請已過期，請對方重新出示';
  return p;
}

const replyAad = (circle: string, nonce: string) => utf8ToBytes(`circlereply|${circle}|${nonce}`);
export function encodeCircleReply(circle: string, nonce: string, key: string, me: CircleMemberInfo, random: RandomBytes = defaultRandom): string {
  const n = random(12);
  const ct = gcm(fromBase64Url(key), n, replyAad(circle, nonce)).encrypt(utf8ToBytes(JSON.stringify(me)));
  const out = new Uint8Array(12 + ct.length); out.set(n, 0); out.set(ct, 12);
  return encode({ v: 1, type: 'circleReply', circle, nonce, sealed: toBase64Url(out) } satisfies CircleReplyCode);
}
/** 解開回覆碼：只接受自己發出、還沒用過的 nonce */
export function decodeCircleReply(text: string, circle: string, key: string, pendingNonces: string[]): { member: CircleMemberInfo; nonce: string } | string {
  const p = decode(text) as CircleReplyCode | null;
  if (!p || p.v !== 1 || p.type !== 'circleReply') return '這不是親友圈回覆碼';
  if (p.circle !== circle) return '這不是這個親友圈的回覆碼';
  if (!pendingNonces.includes(p.nonce)) return '回覆碼已用過或邀請已失效';
  try {
    const b = fromBase64Url(p.sealed);
    const m = JSON.parse(bytesToUtf8(gcm(fromBase64Url(key), b.slice(0, 12), replyAad(circle, p.nonce)).decrypt(b.slice(12)))) as CircleMemberInfo;
    if (!m.household || !m.pub || typeof m.nick !== 'string') return '回覆碼內容不完整';
    return { member: m, nonce: p.nonce };
  } catch {
    return '回覆碼解不開';
  }
}

/** 是不是親友圈的碼（家人邀請碼解析時排除） */
export const circleCodeType = (text: string): 'circle' | 'circleReply' | null => {
  const t = decode(text)?.type;
  return t === 'circle' || t === 'circleReply' ? t : null;
};

// ── 發布內容組裝：只發布標記的物品，只含名稱、狀態、備註 ──
export interface ListingRow { id: string; itemId: string; mode: CircleMode; circles: string[]; note?: string | null; isDeleted?: boolean }
export interface LoanRow { id: string; circle: string; itemId: string; borrower: string; borrowerNick?: string; status: LoanStatus; dueDate?: string | null; at?: string; updatedAt?: string; isDeleted?: boolean }

export function buildFeedItems(circle: string, listings: ListingRow[], items: Array<{ id: string; name: string; isDeleted?: boolean }>, loans: LoanRow[]): CircleItem[] {
  const out: CircleItem[] = [];
  for (const l of listings) {
    if (l.isDeleted || !l.circles.includes(circle)) continue;
    const it = items.find((x) => x.id === l.itemId && !x.isDeleted);
    if (!it) continue;
    const lent = loans.find((x) => !x.isDeleted && x.itemId === l.itemId && x.status === 'lent');
    out.push({
      id: l.itemId, name: it.name, mode: l.mode, status: lent ? 'lent' : 'available',
      ...(l.note ? { note: l.note } : {}),
      ...(lent ? { borrower: lent.borrower, dueDate: lent.dueDate ?? null } : {}),
    });
  }
  return out;
}

/** 物主端的回覆：只回覆給這個圈的成員 */
export function buildReplies(circle: string, loans: LoanRow[]): CircleReplyRow[] {
  return loans.filter((l) => !l.isDeleted && l.circle === circle).map((l) => ({ request: l.id, from: l.borrower, item: l.itemId, status: l.status, dueDate: l.dueDate ?? null, at: l.updatedAt ?? l.at ?? '' }));
}

// ── 借用狀態機（以物主端為準） ──
export type LoanAction = 'approve' | 'decline' | 'lend' | 'return' | 'cancel';
const NEXT: Record<LoanStatus, Partial<Record<LoanAction, LoanStatus>>> = {
  requested: { approve: 'approved', decline: 'declined', lend: 'lent', cancel: 'cancelled' },
  approved: { lend: 'lent', decline: 'declined', cancel: 'cancelled' },
  lent: { return: 'returned' },
  declined: {},
  returned: {},
  cancelled: {},
};
export function nextLoanStatus(cur: LoanStatus, action: LoanAction): LoanStatus | null {
  return NEXT[cur]?.[action] ?? null;
}
export const LOAN_OPEN: LoanStatus[] = ['requested', 'approved', 'lent'];

/** 物主端：別家申請借我的物品（申請者發布的申請 ＋ 我的借出紀錄；申請者取消且還沒借出＝已取消） */
export type IncomingRequest = Omit<CircleRequest, 'status'> & { from: string; nick: string; status: LoanStatus };
export function incomingRequests(me: string, feeds: CircleFeed[], loans: LoanRow[], circle: string): IncomingRequest[] {
  const out: IncomingRequest[] = [];
  for (const f of feeds) {
    if (f.household === me || f.circle !== circle || f.left) continue;
    for (const r of f.requests) {
      if (r.to !== me) continue;
      const loan = loans.find((l) => l.id === r.id && !l.isDeleted);
      let status: LoanStatus = loan?.status ?? 'requested';
      if (r.status === 'cancelled' && status !== 'lent' && status !== 'returned') status = 'cancelled';
      out.push({ ...r, from: f.household, nick: f.nick, status });
    }
  }
  return out;
}

/** 申請者：我的申請目前狀態（以物主端回覆為準，還沒回覆＝已申請） */
export function outgoingStatus(req: CircleRequest, ownerFeed: CircleFeed | null | undefined): LoanStatus {
  if (req.status === 'cancelled') {
    const r = ownerFeed?.replies.find((x) => x.request === req.id);
    return r && (r.status === 'lent' || r.status === 'returned') ? r.status : 'cancelled';
  }
  const r = ownerFeed?.replies.find((x) => x.request === req.id);
  return r?.status ?? 'requested';
}

/** 合併成員名單：自己知道的＋各家轉發的（同一家以較新的加入時間為準），排除已退出、被移出、封鎖的 */
export function mergeMembers(known: CircleMemberInfo[], forwarded: CircleMemberInfo[], exclude: string[]): CircleMemberInfo[] {
  const map = new Map<string, CircleMemberInfo>();
  for (const m of [...known, ...forwarded]) {
    if (!m?.household || exclude.includes(m.household)) continue;
    const cur = map.get(m.household);
    if (!cur || (m.joinedAt ?? '') > (cur.joinedAt ?? '')) map.set(m.household, m);
  }
  return [...map.values()];
}
