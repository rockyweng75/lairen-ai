import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { gcm } from '@noble/ciphers/aes.js';
import { defaultRandom, fromBase64Url, toBase64Url, type RandomBytes } from './crypto';
import type { SyncConfig } from './invite';
import { unwrapGrant } from './keys';
import { ephemeralP256, p256SharedX } from './identity';

/**
 * 換家庭金鑰與同步權杖（#52）。
 *
 * 變更紀錄沒有簽章，持有家庭金鑰的人（包括被移除的裝置）都能寫紀錄，
 * 所以新金鑰的封裝要能證明「寄件者是某台有效裝置」：
 * - 封裝金鑰＝HKDF(X25519(臨時私鑰, 收件公鑰) ‖ X25519(寄件裝置私鑰, 收件公鑰))：sealed box＋寄件裝置驗證
 * - AAD 綁家庭 id、版本、輪換 id、收件與寄件裝置與公鑰：不同家庭、版本、裝置的封裝不能互換
 * - 收件端只收「在這個版本之前沒被移除、公鑰與成員資料一致」的裝置寄的封裝
 * - 紀錄裡只有裝置 id、公鑰與密文；金鑰與同步權杖明文不寫進紀錄、不經中繼
 */

export interface HouseholdKeyGrant {
  epoch: number;
  /** 這次輪換的隨機 id（兩台裝置同時輪換時用來決定勝者） */
  rotation: string;
  recipient: string;
  recipientPub: string;
  /** 寄件裝置 id 與公鑰 */
  from: string;
  fromPub: string;
  sealed: string;
  /**
   * 封裝格式版本（#59）：沒有＝v2（X25519）；3＝收件裝置有硬體身分金鑰，另加 P-256 ECDH（安全晶片內運算）。
   * 兩種並存，收件端依版本處理；既有密文不改。
   */
  v?: 3;
  /** v3：收件裝置的 P-256 金鑰協商公鑰 */
  recipientAgree?: string;
}

/** 封裝內容（只有收件裝置解得開） */
export interface HouseholdKeyPayload {
  key: string;
  epoch: number;
  rotation: string;
  /** 新的同步設定（中繼的新權杖；雲端硬碟維持同一個資料夾） */
  sync: SyncConfig | null;
}

/** #52 之前的舊格式（keyring）：static-static 包裝、沒有 AAD */
export interface LegacyKeyGrant {
  epoch: number;
  recipient: string;
  /** 寄件裝置公鑰 */
  from: string;
  wrapped: string;
}

/** 成員資料（含已刪除的成員；devices＝裝置 id → 公鑰） */
export interface MemberDevices {
  id: string;
  isDeleted?: boolean;
  devices?: Record<string, string>;
}

/** 移除裝置紀錄的判斷用欄位（DeviceRevoke 的子集） */
export interface RevokeMark {
  deviceId: string;
  member?: string;
  publicKey?: string;
  /** 從哪個家庭金鑰版本起排除（這版以前它寄的封裝仍有效）；沒有＝一律排除 */
  epoch?: number;
  /** 移除時已收到這台到第幾號；之後的紀錄一律忽略（沒有＝不限制，舊資料相容） */
  upToSeq?: number;
}

/** 這台裝置上的家庭金鑰環 */
export interface HouseholdKeyRing {
  epoch: number;
  keys: Record<number, string>;
  /** 各版本採用的輪換 id */
  rotations?: Record<number, string>;
  /** 同時輪換時輸的那把（只用來解密） */
  alt?: string[];
}

const INFO = utf8ToBytes('homeinv-household-key-v2');
const INFO_V3 = utf8ToBytes('homeinv-household-key-v3');

const aad = (householdId: string, g: Omit<HouseholdKeyGrant, 'sealed'>) =>
  utf8ToBytes(g.v === 3
    ? `v3|${householdId}|${g.epoch}|${g.rotation}|${g.recipient}|${g.recipientPub}|${g.recipientAgree}|${g.from}|${g.fromPub}`
    : `${householdId}|${g.epoch}|${g.rotation}|${g.recipient}|${g.recipientPub}|${g.from}|${g.fromPub}`);

/** v3：ikm 再加上 P-256(臨時, 收件裝置晶片內的金鑰協商金鑰)；沒有安全晶片算不出來 */
function deriveKeyV3(ephShared: Uint8Array, staticShared: Uint8Array, p256Shared: Uint8Array, ephPub: Uint8Array, rPub: Uint8Array, sPub: Uint8Array, ephP: Uint8Array, rAgree: Uint8Array) {
  const ikm = new Uint8Array(96);
  ikm.set(ephShared, 0);
  ikm.set(staticShared, 32);
  ikm.set(p256Shared, 64);
  const salt = new Uint8Array(96 + 65 + 65);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  salt.set(sPub, 64);
  salt.set(ephP, 96);
  salt.set(rAgree, 161);
  return hkdf(sha256, ikm, salt, INFO_V3, 32);
}

/** v3 封裝的臨時 P-256 公鑰（base64url）；收件端先交給安全晶片算 ECDH */
export function householdV3Ephemerals(grants: HouseholdKeyGrant[], deviceId: string): string[] {
  const out: string[] = [];
  for (const g of grants) {
    if (g.v !== 3 || g.recipient !== deviceId) continue;
    try {
      const b = fromBase64Url(g.sealed);
      if (b.length >= 32 + 65 + 12 + 16) out.push(toBase64Url(b.slice(32, 97)));
    } catch {
      /* 格式錯誤 */
    }
  }
  return out;
}

function deriveKey(ephShared: Uint8Array, staticShared: Uint8Array, ephPub: Uint8Array, rPub: Uint8Array, sPub: Uint8Array) {
  const ikm = new Uint8Array(64);
  ikm.set(ephShared, 0);
  ikm.set(staticShared, 32);
  const salt = new Uint8Array(96);
  salt.set(ephPub, 0);
  salt.set(rPub, 32);
  salt.set(sPub, 64);
  return hkdf(sha256, ikm, salt, INFO, 32);
}

/** 封裝新家庭金鑰給一台裝置：回傳 臨時公鑰(32)＋nonce(12)＋密文 */
export function sealHouseholdKey(
  householdId: string,
  sender: { deviceId: string; privateKey: string; publicKey: string },
  recipient: { deviceId: string; publicKey: string; agree?: string },
  payload: HouseholdKeyPayload,
  random: RandomBytes = defaultRandom,
): HouseholdKeyGrant {
  const head = { epoch: payload.epoch, rotation: payload.rotation, recipient: recipient.deviceId, recipientPub: recipient.publicKey, from: sender.deviceId, fromPub: sender.publicKey };
  const eph = random(32);
  const ephPub = x25519.getPublicKey(eph);
  const rPub = fromBase64Url(recipient.publicKey);
  if (recipient.agree) {
    const h3 = { ...head, v: 3 as const, recipientAgree: recipient.agree };
    const ephP = ephemeralP256(random);
    const rAgree = fromBase64Url(recipient.agree);
    const k = deriveKeyV3(x25519.getSharedSecret(eph, rPub), x25519.getSharedSecret(fromBase64Url(sender.privateKey), rPub), p256SharedX(ephP.priv, rAgree), ephPub, rPub, fromBase64Url(sender.publicKey), ephP.pub, rAgree);
    const nonce = random(12);
    const ct = gcm(k, nonce, aad(householdId, h3)).encrypt(utf8ToBytes(JSON.stringify(payload)));
    const out = new Uint8Array(32 + 65 + 12 + ct.length);
    out.set(ephPub, 0);
    out.set(ephP.pub, 32);
    out.set(nonce, 97);
    out.set(ct, 109);
    return { ...h3, sealed: toBase64Url(out) };
  }
  const k = deriveKey(x25519.getSharedSecret(eph, rPub), x25519.getSharedSecret(fromBase64Url(sender.privateKey), rPub), ephPub, rPub, fromBase64Url(sender.publicKey));
  const nonce = random(12);
  const ct = gcm(k, nonce, aad(householdId, head)).encrypt(utf8ToBytes(JSON.stringify(payload)));
  const out = new Uint8Array(44 + ct.length);
  out.set(ephPub, 0);
  out.set(nonce, 32);
  out.set(ct, 44);
  return { ...head, sealed: toBase64Url(out) };
}

/**
 * 解開給這台的封裝；內容與紀錄欄位不一致或被竄改時丟出錯誤。
 * v3 需要 p256（臨時公鑰 → 安全晶片算出的共享秘密，見 householdV3Ephemerals／precomputeP256）。
 */
export function openHouseholdKey(householdId: string, recipientPriv: string, g: HouseholdKeyGrant, p256?: Record<string, Uint8Array>): HouseholdKeyPayload {
  const b = fromBase64Url(g.sealed);
  const v3 = g.v === 3;
  if (g.v != null && !v3) throw new Error('不支援的封裝版本');
  if (b.length < (v3 ? 109 : 44) + 16) throw new Error('密文長度不正確');
  const priv = fromBase64Url(recipientPriv);
  const rPub = x25519.getPublicKey(priv);
  if (toBase64Url(rPub) !== g.recipientPub) throw new Error('不是給這台裝置的封裝');
  const ephPub = b.slice(0, 32);
  const { sealed: _s, ...head } = g;
  let k: Uint8Array;
  let body: Uint8Array;
  let nonce: Uint8Array;
  if (v3) {
    if (!g.recipientAgree) throw new Error('封裝缺少收件金鑰');
    const ephP = b.slice(32, 97);
    const shared = p256?.[toBase64Url(ephP)];
    if (!shared) throw new Error('需要這台裝置的安全晶片');
    k = deriveKeyV3(x25519.getSharedSecret(priv, ephPub), x25519.getSharedSecret(priv, fromBase64Url(g.fromPub)), shared, ephPub, rPub, fromBase64Url(g.fromPub), ephP, fromBase64Url(g.recipientAgree));
    nonce = b.slice(97, 109);
    body = b.slice(109);
  } else {
    k = deriveKey(x25519.getSharedSecret(priv, ephPub), x25519.getSharedSecret(priv, fromBase64Url(g.fromPub)), ephPub, rPub, fromBase64Url(g.fromPub));
    nonce = b.slice(32, 44);
    body = b.slice(44);
  }
  const p = JSON.parse(bytesToUtf8(gcm(k, nonce, aad(householdId, head)).decrypt(body))) as HouseholdKeyPayload;
  if (p.epoch !== g.epoch || p.rotation !== g.rotation || typeof p.key !== 'string') throw new Error('封裝內容不一致');
  return p;
}

/**
 * 寄件裝置在這個版本是否可信：
 * - 在成員資料裡、公鑰一致，且成員沒被刪除、裝置沒被移除；或
 * - 之後才被移除（移除紀錄的 epoch 大於這個版本，公鑰與紀錄一致）：離線很久的裝置補收舊版本時仍有效
 */
export function trustedSender(members: MemberDevices[], revokes: RevokeMark[], deviceId: string, publicKey: string, epoch: number): boolean {
  const rv = revokes.filter((r) => r.deviceId === deviceId);
  if (rv.some((r) => r.epoch == null || r.epoch <= epoch)) return false;
  const owner = members.find((m) => m.devices?.[deviceId] === publicKey);
  if (owner && !owner.isDeleted && !rv.length) return true;
  // 之後才被移除：以移除紀錄上的公鑰為準
  return rv.length > 0 && rv.every((r) => r.epoch! > epoch && r.publicKey === publicKey);
}

const isRevokedDevice = (revokes: RevokeMark[], deviceId: string) => revokes.some((r) => r.deviceId === deviceId);

export interface RotationPlan {
  epoch: number;
  rotation: string;
  key: string;
  sync: SyncConfig | null;
  grants: HouseholdKeyGrant[];
  /** 收到新金鑰的裝置（給使用者核對） */
  recipients: Array<{ member: string; deviceId: string }>;
  /** 沒有登記公鑰、需要重新配對的成員 */
  missingMembers: string[];
}

/**
 * 產生新家庭金鑰（版本＋1）與新同步權杖，封裝給其餘有效裝置。
 * revoke＝這次要移除的裝置；removeMember＝這次要移除的成員（他的裝置全部排除）。
 */
export function planHouseholdKeyRotation(input: {
  householdId: string;
  me: { member: string; deviceId: string; privateKey: string; publicKey: string };
  epoch: number;
  members: MemberDevices[];
  revokes: RevokeMark[];
  revoke?: string[];
  removeMember?: string | null;
  sync: SyncConfig | null;
  /** 有硬體身分金鑰的裝置（裝置 id → P-256 金鑰協商公鑰）：用 v3 封裝（#59） */
  agree?: Record<string, string>;
  /** 不封裝給這些裝置（#59 家庭規則：未通過硬體證明、使用者決定排除） */
  exclude?: string[];
  random?: RandomBytes;
}): RotationPlan | string {
  const random = input.random ?? defaultRandom;
  const revokeNow = new Set(input.revoke ?? []);
  if (isRevokedDevice(input.revokes, input.me.deviceId)) return '這台裝置已被移除';
  if (revokeNow.has(input.me.deviceId)) return '不能移除目前這台裝置';
  if (input.removeMember && input.removeMember === input.me.member) return '不能移除自己';
  const epoch = input.epoch + 1;
  const rotation = toBase64Url(random(16));
  const key = toBase64Url(random(32));
  const sync: SyncConfig | null = input.sync?.kind === 'relay' ? { ...input.sync, token: toBase64Url(random(24)) } : input.sync;
  const payload: HouseholdKeyPayload = { key, epoch, rotation, sync };
  const grants: HouseholdKeyGrant[] = [];
  const recipients: RotationPlan['recipients'] = [];
  const missingMembers: string[] = [];
  for (const m of input.members) {
    if (m.isDeleted || m.id === input.removeMember) continue;
    const devs = Object.entries(m.devices ?? {}).filter(([id, pub]) => !!pub && !revokeNow.has(id) && !isRevokedDevice(input.revokes, id) && (id === input.me.deviceId || !input.exclude?.includes(id)));
    if (!devs.length) {
      if (m.id !== input.me.member) missingMembers.push(m.id);
      continue;
    }
    for (const [deviceId, publicKey] of devs) {
      grants.push(sealHouseholdKey(input.householdId, input.me, { deviceId, publicKey, agree: input.agree?.[deviceId] }, payload, random));
      // 也封裝給自己：換權杖後若來不及存檔（App 被關掉），重開時仍能從紀錄取回
      if (deviceId !== input.me.deviceId) recipients.push({ member: m.id, deviceId });
    }
  }
  return { epoch, rotation, key, sync, grants, recipients, missingMembers };
}

export interface ReceivedKeys {
  ring: HouseholdKeyRing;
  /** 最新版本的同步設定（undefined＝沒有新版本） */
  sync?: SyncConfig | null;
  /** 這次收下或改用的版本 */
  adopted: Array<{ epoch: number; rotation: string; from: string }>;
}

/**
 * 收下給這台的新家庭金鑰。
 * - 只收可信寄件裝置的封裝（trustedSender），內容與欄位一致
 * - 同一版本有多次輪換（兩台同時換）：中繼回報的那次（winners）優先，否則 rotation 較小的勝；輸的金鑰放進 alt 只用來解密
 * 沒有變化時 ring 回傳原本的物件。
 */
export function receiveHouseholdKeys(input: {
  householdId: string;
  deviceId: string;
  privateKey: string;
  publicKey: string;
  grants: HouseholdKeyGrant[];
  legacy?: LegacyKeyGrant[];
  members: MemberDevices[];
  revokes: RevokeMark[];
  ring: HouseholdKeyRing;
  /** 中繼採用的輪換（版本 → rotation） */
  winners?: Record<number, string>;
  /** 這台的硬體金鑰協商公鑰（v3 封裝的收件金鑰需一致） */
  agree?: string;
  /** v3：安全晶片算好的共享秘密（臨時公鑰 → 32 bytes） */
  p256?: Record<string, Uint8Array>;
}): ReceivedKeys {
  const { ring } = input;
  const found = new Map<number, Array<{ rotation: string; from: string; payload: HouseholdKeyPayload }>>();
  const add = (epoch: number, v: { rotation: string; from: string; payload: HouseholdKeyPayload }) => (found.get(epoch) ?? found.set(epoch, []).get(epoch)!).push(v);
  for (const g of input.grants) {
    if (g.recipient !== input.deviceId || g.recipientPub !== input.publicKey) continue;
    if (ring.rotations?.[g.epoch] === g.rotation) continue; // 已收過這次輪換
    if (g.v === 3 && (!input.agree || g.recipientAgree !== input.agree)) continue;
    if (!trustedSender(input.members, input.revokes, g.from, g.fromPub, g.epoch)) continue;
    try {
      add(g.epoch, { rotation: g.rotation, from: g.from, payload: openHouseholdKey(input.householdId, input.privateKey, g, input.p256) });
    } catch {
      /* 被竄改或不是給我的 */
    }
  }
  // 舊格式：寄件公鑰也必須是可信裝置
  for (const g of input.legacy ?? []) {
    if (g.recipient !== input.deviceId || g.epoch <= ring.epoch || ring.keys[g.epoch]) continue;
    const sender = input.members.flatMap((m) => Object.entries(m.devices ?? {})).find(([, pub]) => pub === g.from);
    if (!sender || !trustedSender(input.members, input.revokes, sender[0], g.from, g.epoch)) continue;
    try {
      const k = unwrapGrant(input.privateKey, g.from, g.wrapped);
      if (k.epoch !== g.epoch) continue;
      add(g.epoch, { rotation: `legacy:${sender[0]}`, from: sender[0], payload: { key: k.key, epoch: k.epoch, rotation: `legacy:${sender[0]}`, sync: k.sync } });
    } catch {
      /* 解不開 */
    }
  }
  if (!found.size) return { ring, adopted: [] };

  const keys = { ...ring.keys };
  const rotations = { ...(ring.rotations ?? {}) };
  const alt = new Set(ring.alt ?? []);
  let epoch = ring.epoch;
  let sync: SyncConfig | null | undefined;
  const adopted: ReceivedKeys['adopted'] = [];
  for (const e of [...found.keys()].sort((a, b) => a - b)) {
    const list = found.get(e)!;
    const mineRotation = rotations[e];
    const mineKey = keys[e];
    type Cand = (typeof list)[number];
    const best = [...list].sort((x, y) => (x.rotation < y.rotation ? -1 : x.rotation > y.rotation ? 1 : 0))[0];
    const w = input.winners?.[e];
    let choice: Cand | 'mine' | null;
    if (w) choice = mineRotation === w ? 'mine' : list.find((c) => c.rotation === w) ?? (mineKey ? 'mine' : null);
    else if (mineKey) choice = !mineRotation || mineRotation <= best.rotation ? 'mine' : best;
    else choice = best;
    // 輸的那幾把只用來解密（已用它加密的批次仍讀得到）
    for (const c of list) if (c !== choice) alt.add(c.payload.key);
    if (!choice) continue; // 中繼採用的那次還沒收到：先不換
    if (choice !== 'mine') {
      if (mineKey && mineKey !== choice.payload.key) alt.add(mineKey);
      keys[e] = choice.payload.key;
      rotations[e] = choice.rotation;
      alt.delete(choice.payload.key);
      adopted.push({ epoch: e, rotation: choice.rotation, from: choice.from });
      if (e >= epoch) {
        epoch = e;
        sync = choice.payload.sync;
      }
    }
  }
  for (const k of Object.values(keys)) alt.delete(k);
  if (!adopted.length && alt.size === (ring.alt ?? []).length) return { ring, adopted: [] };
  return { ring: { epoch, keys, rotations, alt: [...alt] }, ...(sync !== undefined ? { sync } : {}), adopted };
}

/**
 * 換金鑰後忽略被移除裝置的新紀錄：同一台裝置流水號超過移除當時已收到的部分一律不收。
 * （被移除的裝置可能還有雲端硬碟的寫入權限；中繼則在換權杖後就寫不進來）
 */
export function revokedOpFilter(revokes: RevokeMark[]): (op: { device: string; seq: number }) => boolean {
  const limit = new Map<string, number>();
  for (const r of revokes) if (r.upToSeq != null) limit.set(r.deviceId, Math.min(limit.get(r.deviceId) ?? Infinity, r.upToSeq));
  return (op) => {
    const n = limit.get(op.device);
    return n == null || op.seq <= n;
  };
}
