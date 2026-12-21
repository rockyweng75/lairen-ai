import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { utf8ToBytes } from '@noble/ciphers/utils.js';
import { defaultRandom, toBase64Url, type RandomBytes } from './crypto';
import { verifyP256, type IdentitySigner } from './identity';

/**
 * 同步中繼的裝置簽章請求（#59）：每個請求由裝置的 P-256 簽章金鑰簽
 * method＋路徑（含查詢字串）＋body 的 SHA-256＋時間戳＋nonce＋裝置 id。
 * - 中繼只存各裝置的簽章公鑰；簽章證明是哪台裝置
 * - #253 權杖證明（x-lairen-proof）：HMAC-SHA256(SHA-256(權杖), 簽章字串) 證明知道這個家庭目前的權杖，
 *   權杖本身不再送出（走 http 被看到也不能重用）；中繼只存權杖雜湊，換權杖後舊的證明立刻失效
 * - 時間差超過 RELAY_SIG_SKEW_MS 拒絕；同一 nonce 在時間窗內只能用一次（防重放）
 * - 家庭開啟「只接受簽章」後，只有權杖、沒有裝置私鑰的請求一律拒絕
 * - 最高等級由安全晶片簽；其他等級用加密區內的軟體金鑰
 */
export const RELAY_SIG_SKEW_MS = 5 * 60 * 1000;
export const RELAY_SIG_HEADERS = { device: 'x-lairen-device', ts: 'x-lairen-ts', nonce: 'x-lairen-nonce', sig: 'x-lairen-sig', proof: 'x-lairen-proof' } as const;

/** 權杖雜湊（中繼存的就是這個；換權杖、登記家庭時只送雜湊） */
export const relayTokenHash = (token: string) => bytesToHex(sha256(utf8ToBytes(token)));

/** #253 權杖證明：HMAC-SHA256(權杖雜湊, 簽章字串) hex */
export const relayTokenProof = (tokenHashHex: string, canonical: string) => bytesToHex(hmac(sha256, hexToBytes(tokenHashHex), utf8ToBytes(canonical)));

export const bodyHash = (body: Uint8Array | string | null | undefined) =>
  bytesToHex(sha256(body == null ? new Uint8Array(0) : typeof body === 'string' ? utf8ToBytes(body) : body));

export function canonicalRelayRequest(r: { method: string; path: string; bodyHash: string; ts: string; nonce: string; device: string }): string {
  return `lairen-relay-v1\n${r.method.toUpperCase()}\n${r.path}\n${r.bodyHash}\n${r.ts}\n${r.nonce}\n${r.device}`;
}

export interface RelaySigner {
  deviceId: string;
  signer: Pick<IdentitySigner, 'signBytes' | 'sign'>;
  /** #253 中繼支援權杖證明：不送權杖本身，改送證明 */
  proof?: boolean;
}

/** 產生簽章標頭；path＝送出的路徑與查詢字串（例：/h/<家庭>/batches?vector=…）；給 token 時附上權杖證明 */
export async function signRelayRequest(s: RelaySigner, method: string, path: string, body?: Uint8Array | string | null, now: number = Date.now(), random: RandomBytes = defaultRandom, token?: string): Promise<Record<string, string>> {
  const ts = String(now);
  const nonce = toBase64Url(random(16));
  const msg = canonicalRelayRequest({ method, path, bodyHash: bodyHash(body), ts, nonce, device: s.deviceId });
  const sig = toBase64Url(await s.signer.signBytes(utf8ToBytes(msg)));
  return { [RELAY_SIG_HEADERS.device]: s.deviceId, [RELAY_SIG_HEADERS.ts]: ts, [RELAY_SIG_HEADERS.nonce]: nonce, [RELAY_SIG_HEADERS.sig]: sig, ...(token ? { [RELAY_SIG_HEADERS.proof]: relayTokenProof(relayTokenHash(token), msg) } : {}) };
}

export type RelaySigCheck = 'ok' | 'skew' | 'bad-signature' | 'malformed';

/** 驗證簽章與時間（nonce 是否重複由呼叫端記錄） */
export function verifyRelayRequest(pub: string, r: { method: string; path: string; bodyHash: string; ts: string; nonce: string; device: string; sig: string }, now: number = Date.now(), skew = RELAY_SIG_SKEW_MS): RelaySigCheck {
  if (!/^\d{1,16}$/.test(r.ts) || !/^[A-Za-z0-9_-]{16,64}$/.test(r.nonce) || !/^[A-Za-z0-9-]{8,64}$/.test(r.device)) return 'malformed';
  if (Math.abs(now - Number(r.ts)) > skew) return 'skew';
  return verifyP256(pub, utf8ToBytes(canonicalRelayRequest(r)), r.sig) ? 'ok' : 'bad-signature';
}
