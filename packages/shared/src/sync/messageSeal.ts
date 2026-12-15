import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { gcm } from '@noble/ciphers/aes.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';
import type { MemberDevices, RevokeMark } from './householdKey';

/**
 * 家庭私訊（issue 104-A）：沿用 #93 的逐裝置點對點封裝，只有對話雙方（含本人的其他裝置）解得開。
 *
 * - 每台收件裝置各封一份：臨時 X25519＋寄件裝置 X25519 → HKDF-SHA256（info `homeinv-message-v1`）→ AES-256-GCM
 * - AAD 綁家庭 id、訊息 id、對話、寄件成員／裝置／公鑰、收件裝置與公鑰：換對話、換裝置、竄改都解不開
 * - 外層仍是家庭金鑰加密的同步批次；中繼與雲端硬碟只轉送密文。全家訊息不另外封裝（內容在家庭金鑰加密的紀錄裡）
 */

/** 私訊封裝的內容 */
export interface DirectPayload { id: string; thread: string; text: string; link: { kind: 'item' | 'plan'; id: string; label: string } | null }
/** 每台收件裝置一份：收件公鑰＋密文（臨時公鑰(32)＋nonce(12)＋密文） */
export interface MessageSeal { pub: string; sealed: string }
export interface DirectHead { id: string; thread: string; from: string; fromDevice: string; fromPub: string }

const INFO = utf8ToBytes('homeinv-message-v1');
const aad = (householdId: string, h: DirectHead, recipient: string, recipientPub: string) =>
  utf8ToBytes(`message|${householdId}|${h.id}|${h.thread}|${h.from}|${h.fromDevice}|${h.fromPub}|${recipient}|${recipientPub}`);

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

/** 封裝給每台收件裝置；回傳 裝置 id → 封裝 */
export function sealDirect(
  householdId: string,
  sender: { member: string; deviceId: string; privateKey: string; publicKey: string },
  recipients: Array<{ deviceId: string; publicKey: string }>,
  payload: DirectPayload,
  random: RandomBytes = defaultRandom,
): Record<string, MessageSeal> {
  const head: DirectHead = { id: payload.id, thread: payload.thread, from: sender.member, fromDevice: sender.deviceId, fromPub: sender.publicKey };
  const sPriv = fromBase64Url(sender.privateKey);
  const sPub = fromBase64Url(sender.publicKey);
  const body = utf8ToBytes(JSON.stringify(payload));
  const out: Record<string, MessageSeal> = {};
  for (const r of recipients) {
    const rPub = fromBase64Url(r.publicKey);
    const eph = random(32);
    const ephPub = x25519.getPublicKey(eph);
    const k = derive(x25519.getSharedSecret(eph, rPub), x25519.getSharedSecret(sPriv, rPub), ephPub, rPub, sPub);
    const nonce = random(12);
    const ct = gcm(k, nonce, aad(householdId, head, r.deviceId, r.publicKey)).encrypt(body);
    const b = new Uint8Array(44 + ct.length);
    b.set(ephPub, 0);
    b.set(nonce, 32);
    b.set(ct, 44);
    out[r.deviceId] = { pub: r.publicKey, sealed: toBase64Url(b) };
  }
  return out;
}

/** 解開給這台的私訊；沒有給這台、公鑰不符、竄改、內容不一致都丟錯 */
export function openDirect(householdId: string, me: { deviceId: string; privateKey: string }, head: DirectHead, seals: Record<string, MessageSeal> | null | undefined): DirectPayload {
  const s = seals?.[me.deviceId];
  if (!s) throw new Error('不是給這台裝置的訊息');
  const priv = fromBase64Url(me.privateKey);
  const rPub = x25519.getPublicKey(priv);
  if (toBase64Url(rPub) !== s.pub) throw new Error('不是給這台裝置的訊息');
  const b = fromBase64Url(s.sealed);
  if (b.length < 44 + 16) throw new Error('密文長度不正確');
  const ephPub = b.slice(0, 32);
  const sPub = fromBase64Url(head.fromPub);
  const k = derive(x25519.getSharedSecret(priv, ephPub), x25519.getSharedSecret(priv, sPub), ephPub, rPub, sPub);
  const p = JSON.parse(bytesToUtf8(gcm(k, b.slice(32, 44), aad(householdId, head, me.deviceId, s.pub)).decrypt(b.slice(44)))) as DirectPayload;
  if (p.id !== head.id || p.thread !== head.thread || typeof p.text !== 'string') throw new Error('訊息內容不一致');
  return p;
}

/** 私訊的收件裝置：對話成員（含本人）未刪除、有公鑰、沒被移除的每台裝置 */
export function directRecipients(members: MemberDevices[], revokes: RevokeMark[], memberIds: string[]): Array<{ member: string; deviceId: string; publicKey: string }> {
  const revoked = new Set(revokes.map((r) => r.deviceId));
  const out: Array<{ member: string; deviceId: string; publicKey: string }> = [];
  for (const m of members) {
    if (m.isDeleted || !memberIds.includes(m.id)) continue;
    for (const [deviceId, publicKey] of Object.entries(m.devices ?? {})) if (publicKey && !revoked.has(deviceId)) out.push({ member: m.id, deviceId, publicKey });
  }
  return out;
}

/** 寄件裝置可信：寄件成員資料裡有這台、公鑰一致、沒被移除 */
export function trustedMessageSender(members: MemberDevices[], revokes: RevokeMark[], head: Pick<DirectHead, 'from' | 'fromDevice' | 'fromPub'>): boolean {
  if (revokes.some((r) => r.deviceId === head.fromDevice)) return false;
  const m = members.find((x) => x.id === head.from);
  return !!m && m.devices?.[head.fromDevice] === head.fromPub;
}
