import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { gcm } from '@noble/ciphers/aes.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';
import type { MemberDevices, RevokeMark } from './householdKey';
import { KEY_HOSTS, canSendKey, checkUrlPolicy, hostOf } from '../security';

/**
 * 金鑰分享給家人（#93，擁有者決定：逐裝置點對點封裝）。
 *
 * - 擁有者裝置用「每台接收裝置的公鑰」各封一份（臨時 X25519＋寄件裝置 X25519 → HKDF-SHA256 → AES-256-GCM），
 *   只有指定的裝置解得開；不用家庭金鑰共同封裝
 * - AAD 綁家庭 id、分享紀錄 id、服務別、版本、收件裝置與公鑰、寄件裝置與公鑰：錯裝置、錯版本、錯服務、竄改都解不開
 * - 紀錄裡只有裝置 id、公鑰、版本與密文（外層仍是家庭金鑰加密）；中繼與雲端硬碟只轉送密文
 * - 換金鑰（版本＋1）時只封裝給目前有效的裝置：被移除的裝置收不到新版本；新裝置由擁有者裝置在線時補封
 * - 個人帳金鑰、家庭金鑰、同步權杖、雲端硬碟授權不在可分享範圍（型別與 isShareableService 擋）
 */

export const SHAREABLE_SERVICES = ['tdx', 'cwa', 'openMeteo', 'ai', 'unlock'] as const;
export type KeyShareService = (typeof SHAREABLE_SERVICES)[number];
export const isShareableService = (s: unknown): s is KeyShareService => typeof s === 'string' && (SHAREABLE_SERVICES as readonly string[]).includes(s);

export const KEY_SHARE_LABEL: Record<KeyShareService, string> = {
  tdx: 'TDX 運輸資料（台鐵、高鐵、公車）',
  cwa: '氣象署授權碼（天氣警特報）',
  openMeteo: 'Open-Meteo 商用金鑰',
  ai: '線上模型金鑰',
  unlock: '訂閱解鎖碼',
};

/** 服務商後台（移除家人後建議換新金鑰） */
export const KEY_SHARE_CONSOLE: Partial<Record<KeyShareService, string>> = {
  tdx: 'https://tdx.transportdata.tw/user/dataservice/key',
  cwa: 'https://opendata.cwa.gov.tw/user/authkey',
  openMeteo: 'https://open-meteo.com/en/pricing',
};

/** 各服務分享的內容（只在封裝裡） */
export interface SharedAiSecret {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  boundHost: string;
}
export type KeyShareSecret =
  | { service: 'tdx'; value: { clientId: string; clientSecret: string } }
  | { service: 'cwa'; value: string }
  | { service: 'openMeteo'; value: string }
  | { service: 'ai'; value: SharedAiSecret }
  | { service: 'unlock'; value: string };

/** 分享紀錄 keyShare（id＝`<服務>:<擁有者裝置>`）：不含金鑰 */
export interface KeyShare {
  service: KeyShareService;
  /** 擁有者成員 id 與裝置 */
  owner: string;
  ownerDevice: string;
  ownerPub: string;
  version: number;
  /** 金鑰只會送到這些主機（#57）；解鎖碼沒有主機（送到 App 設定的訂閱代理） */
  hosts: string[];
  active: boolean;
}

/** 封裝紀錄 keyShareGrant（id＝`<分享 id>:<收件裝置>:v<版本>`） */
export interface KeyShareGrant {
  share: string;
  service: KeyShareService;
  version: number;
  recipient: string;
  recipientPub: string;
  from: string;
  fromPub: string;
  sealed: string;
}

export interface KeySharePayload {
  share: string;
  service: KeyShareService;
  version: number;
  hosts: string[];
  secret: KeyShareSecret['value'];
}

export const keyShareId = (service: KeyShareService, ownerDevice: string) => `${service}:${ownerDevice}`;
export const keyShareGrantId = (share: string, recipient: string, version: number) => `${share}:${recipient}:v${version}`;

const INFO = utf8ToBytes('homeinv-keyshare-v1');
const aad = (householdId: string, g: Omit<KeyShareGrant, 'sealed'>) =>
  utf8ToBytes(`keyshare|${householdId}|${g.share}|${g.service}|${g.version}|${g.recipient}|${g.recipientPub}|${g.from}|${g.fromPub}`);

function derive(ephShared: Uint8Array, staticShared: Uint8Array, ephPub: Uint8Array, rPub: Uint8Array, sPub: Uint8Array) {
  const ikm = new Uint8Array(64);
  ikm.set(ephShared, 0);
  ikm.set(staticShared, 32);
  const salt = new Uint8Array(96);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  salt.set(sPub, 64);
  return hkdf(sha256, ikm, salt, INFO, 32);
}

/** 封裝給一台裝置：sealed＝臨時公鑰(32)＋nonce(12)＋密文 */
export function sealKeyShare(
  householdId: string,
  sender: { deviceId: string; privateKey: string; publicKey: string },
  recipient: { deviceId: string; publicKey: string },
  payload: KeySharePayload,
  random: RandomBytes = defaultRandom,
): KeyShareGrant {
  if (!isShareableService(payload.service)) throw new Error('這種金鑰不能分享');
  const head = { share: payload.share, service: payload.service, version: payload.version, recipient: recipient.deviceId, recipientPub: recipient.publicKey, from: sender.deviceId, fromPub: sender.publicKey };
  const eph = random(32);
  const ephPub = x25519.getPublicKey(eph);
  const rPub = fromBase64Url(recipient.publicKey);
  const k = derive(x25519.getSharedSecret(eph, rPub), x25519.getSharedSecret(fromBase64Url(sender.privateKey), rPub), ephPub, rPub, fromBase64Url(sender.publicKey));
  const nonce = random(12);
  const ct = gcm(k, nonce, aad(householdId, head)).encrypt(utf8ToBytes(JSON.stringify(payload)));
  const out = new Uint8Array(44 + ct.length);
  out.set(ephPub, 0);
  out.set(nonce, 32);
  out.set(ct, 44);
  return { ...head, sealed: toBase64Url(out) };
}

/** 解開給這台的封裝；不是給這台、欄位被竄改、內容不一致都丟錯 */
export function openKeyShare(householdId: string, recipient: { deviceId: string; privateKey: string }, g: KeyShareGrant): KeySharePayload {
  if (g.recipient !== recipient.deviceId) throw new Error('不是給這台裝置的封裝');
  const b = fromBase64Url(g.sealed);
  if (b.length < 44 + 16) throw new Error('密文長度不正確');
  const priv = fromBase64Url(recipient.privateKey);
  const rPub = x25519.getPublicKey(priv);
  if (toBase64Url(rPub) !== g.recipientPub) throw new Error('不是給這台裝置的封裝');
  const ephPub = b.slice(0, 32);
  const k = derive(x25519.getSharedSecret(priv, ephPub), x25519.getSharedSecret(priv, fromBase64Url(g.fromPub)), ephPub, rPub, fromBase64Url(g.fromPub));
  const { sealed: _s, ...head } = g;
  const p = JSON.parse(bytesToUtf8(gcm(k, b.slice(32, 44), aad(householdId, head)).decrypt(b.slice(44)))) as KeySharePayload;
  if (p.share !== g.share || p.service !== g.service || p.version !== g.version || !isShareableService(p.service)) throw new Error('封裝內容不一致');
  return p;
}

/** 這個服務的金鑰應該送去的主機（#57 白名單）；不合法回傳 null */
export function hostsFor(secret: KeyShareSecret): string[] | null {
  switch (secret.service) {
    case 'tdx': return [KEY_HOSTS.tdx];
    case 'cwa': return [KEY_HOSTS.cwa];
    case 'openMeteo': return [KEY_HOSTS.openMeteo];
    case 'unlock': return [];
    case 'ai': {
      const v = secret.value;
      const fixed: Record<string, string> = { gemini: KEY_HOSTS.gemini, claude: KEY_HOSTS.claude, openai: KEY_HOSTS.openai };
      const host = fixed[v.provider] ?? (v.baseUrl ? hostOf(v.baseUrl) : null);
      if (!host || host !== v.boundHost) return null;
      if (!fixed[v.provider] && !checkUrlPolicy(v.baseUrl, 'key').ok) return null;
      return [host];
    }
  }
}

/** 內容格式與主機白名單檢查（收件端收下前、擁有者封裝前都檢查） */
export function validSharedSecret(service: KeyShareService, value: unknown, hosts: string[]): boolean {
  const ok = (() => {
    switch (service) {
      case 'tdx': { const v = value as { clientId?: unknown; clientSecret?: unknown }; return !!v && typeof v.clientId === 'string' && !!v.clientId && typeof v.clientSecret === 'string' && !!v.clientSecret; }
      case 'cwa': case 'openMeteo': case 'unlock': return typeof value === 'string' && !!value;
      case 'ai': { const v = value as Partial<SharedAiSecret>; return !!v && typeof v.apiKey === 'string' && !!v.apiKey && typeof v.provider === 'string' && typeof v.boundHost === 'string'; }
      default: return false;
    }
  })();
  if (!ok) return false;
  const expect = hostsFor({ service, value } as KeyShareSecret);
  return !!expect && expect.length === hosts.length && expect.every((h, i) => h === hosts[i]);
}

/** 分享的金鑰能不能送到這個網址（主機白名單） */
export const sharedKeyAllowed = (hosts: string[], url: string) => hosts.some((h) => canSendKey(h, url));

/** 擁有者裝置可信：在成員資料裡、公鑰一致、成員沒被刪除、裝置沒被移除 */
export function trustedOwner(members: MemberDevices[], revokes: RevokeMark[], share: Pick<KeyShare, 'owner' | 'ownerDevice' | 'ownerPub'>): boolean {
  if (revokes.some((r) => r.deviceId === share.ownerDevice)) return false;
  const m = members.find((x) => x.id === share.owner);
  return !!m && !m.isDeleted && m.devices?.[share.ownerDevice] === share.ownerPub;
}

/** 收件裝置：未刪除成員的每台有公鑰、沒被移除的裝置（不含擁有者這台） */
export function shareRecipients(members: MemberDevices[], revokes: RevokeMark[], ownerDevice: string): Array<{ member: string; deviceId: string; publicKey: string }> {
  const revoked = new Set(revokes.map((r) => r.deviceId));
  const out: Array<{ member: string; deviceId: string; publicKey: string }> = [];
  for (const m of members) {
    if (m.isDeleted) continue;
    for (const [deviceId, publicKey] of Object.entries(m.devices ?? {})) {
      if (!publicKey || deviceId === ownerDevice || revoked.has(deviceId)) continue;
      out.push({ member: m.id, deviceId, publicKey });
    }
  }
  return out;
}

export interface KeySharePlan {
  shareId: string;
  share: KeyShare;
  grants: KeyShareGrant[];
  /** 要刪除（軟刪除）的封裝紀錄 id：舊版本、停止分享、已移除的裝置 */
  deleteGrants: string[];
  /** 分享紀錄是新的（create）或只要修改（patch） */
  isNew: boolean;
  /** 有沒有要寫的紀錄 */
  changed: boolean;
}

/**
 * 擁有者裝置規劃分享紀錄：
 * - mode 'start'：開始分享（第一次或停止後重新開始），版本＋1，封裝給全部有效裝置
 * - mode 'update'：換了金鑰，版本＋1，重新封裝給目前有效裝置，舊版本封裝刪除
 * - mode 'fill'：同一版本，補封給還沒有封裝的有效裝置（新裝置），並刪掉已移除裝置的封裝
 * - mode 'stop'：停止分享，刪除全部封裝
 */
export function planKeyShare(input: {
  householdId: string;
  me: { member: string; deviceId: string; privateKey: string; publicKey: string };
  mode: 'start' | 'update' | 'fill' | 'stop';
  secret?: KeyShareSecret | null;
  service: KeyShareService;
  existing: KeyShare | null;
  /** 現有的封裝紀錄（含 id） */
  grants: Array<KeyShareGrant & { id: string }>;
  members: MemberDevices[];
  revokes: RevokeMark[];
  random?: RandomBytes;
}): KeySharePlan | string {
  const { me, service } = input;
  if (!isShareableService(service)) return '這種金鑰不能分享';
  if (input.revokes.some((r) => r.deviceId === me.deviceId)) return '這台裝置已被移除';
  const shareId = keyShareId(service, me.deviceId);
  const mine = input.grants.filter((g) => g.share === shareId);
  const prev = input.existing;
  if (prev && prev.ownerDevice !== me.deviceId) return '只有分享的那台裝置能修改';
  if (input.mode === 'stop') {
    if (!prev) return { shareId, share: { service, owner: me.member, ownerDevice: me.deviceId, ownerPub: me.publicKey, version: 0, hosts: [], active: false }, grants: [], deleteGrants: [], isNew: false, changed: false };
    return { shareId, share: { ...prev, active: false }, grants: [], deleteGrants: mine.map((g) => g.id), isNew: false, changed: prev.active || mine.length > 0 };
  }
  const secret = input.secret;
  if (!secret || secret.service !== service) return '還沒有設定這把金鑰';
  const hosts = hostsFor(secret);
  if (!hosts || !validSharedSecret(service, secret.value, hosts)) return '金鑰設定不完整或服務網址不安全，不能分享';
  if (input.mode === 'fill' && (!prev || !prev.active)) return '還沒有開始分享';
  const version = input.mode === 'fill' ? prev!.version : (prev?.version ?? 0) + 1;
  const share: KeyShare = { service, owner: me.member, ownerDevice: me.deviceId, ownerPub: me.publicKey, version, hosts, active: true };
  const recipients = shareRecipients(input.members, input.revokes, me.deviceId);
  const payload: KeySharePayload = { share: shareId, service, version, hosts, secret: secret.value };
  const have = new Set(mine.filter((g) => g.version === version).map((g) => `${g.recipient}|${g.recipientPub}`));
  const grants: KeyShareGrant[] = [];
  for (const r of recipients) {
    if (input.mode === 'fill' && have.has(`${r.deviceId}|${r.publicKey}`)) continue;
    grants.push(sealKeyShare(input.householdId, me, r, payload, input.random));
  }
  const valid = new Set(recipients.map((r) => `${r.deviceId}|${r.publicKey}`));
  // 舊版本、或已不在收件清單（被移除、換了公鑰）的封裝一律刪除
  const deleteGrants = mine.filter((g) => g.version !== version || !valid.has(`${g.recipient}|${g.recipientPub}`)).map((g) => g.id);
  const changed = input.mode !== 'fill' || grants.length > 0 || deleteGrants.length > 0;
  return { shareId, share, grants, deleteGrants, isNew: !prev, changed };
}

/** 這台收到的家人分享金鑰 */
export interface ReceivedShare {
  shareId: string;
  service: KeyShareService;
  owner: string;
  ownerDevice: string;
  version: number;
  hosts: string[];
  secret: KeyShareSecret['value'];
}

/**
 * 收件端：只保留「分享有效、擁有者裝置可信、目前版本有給這台的封裝並解得開、內容通過白名單檢查」的金鑰。
 * 其餘（撤銷、這台被移除、還沒補封、版本更新了但沒有給這台）都不保留；waiting＝有效分享但還沒有給這台的封裝。
 */
export function receiveKeyShares(input: {
  householdId: string;
  me: { member: string; deviceId: string; privateKey: string; publicKey: string };
  shares: Array<KeyShare & { id: string }>;
  grants: Array<KeyShareGrant & { id: string }>;
  members: MemberDevices[];
  revokes: RevokeMark[];
}): { received: ReceivedShare[]; waiting: Array<{ shareId: string; service: KeyShareService; owner: string }> } {
  const { me } = input;
  const received: ReceivedShare[] = [];
  const waiting: Array<{ shareId: string; service: KeyShareService; owner: string }> = [];
  if (input.revokes.some((r) => r.deviceId === me.deviceId)) return { received, waiting };
  const meRow = input.members.find((m) => m.id === me.member);
  if (meRow?.isDeleted) return { received, waiting };
  for (const s of input.shares) {
    if (!s.active || !isShareableService(s.service) || s.ownerDevice === me.deviceId) continue;
    if (s.id !== keyShareId(s.service, s.ownerDevice)) continue;
    if (!trustedOwner(input.members, input.revokes, s)) continue;
    const g = input.grants.find((x) => x.share === s.id && x.version === s.version && x.recipient === me.deviceId && x.recipientPub === me.publicKey && x.from === s.ownerDevice && x.fromPub === s.ownerPub);
    if (!g) {
      waiting.push({ shareId: s.id, service: s.service, owner: s.owner });
      continue;
    }
    try {
      const p = openKeyShare(input.householdId, me, g);
      if (!validSharedSecret(p.service, p.secret, p.hosts) || p.hosts.join('|') !== s.hosts.join('|')) continue;
      received.push({ shareId: s.id, service: s.service, owner: s.owner, ownerDevice: s.ownerDevice, version: s.version, hosts: p.hosts, secret: p.secret });
    } catch {
      /* 竄改、錯裝置 */
    }
  }
  return { received, waiting };
}

/** 擁有者裝置判斷金鑰有沒有換：加鹽 HMAC 指紋（鹽與指紋只存在擁有者裝置的加密區，不寫進紀錄） */
export function keyFingerprint(salt: string, secret: KeyShareSecret): string {
  return toBase64Url(hmac(sha256, utf8ToBytes(salt), utf8ToBytes(JSON.stringify(secret))));
}
