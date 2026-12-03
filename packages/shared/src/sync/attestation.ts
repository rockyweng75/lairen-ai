import { p256 } from '@noble/curves/p256';
import { p384 } from '@noble/curves/p384';
import { p521 } from '@noble/curves/p521';
import { sha256 } from '@noble/hashes/sha256';
import { sha384, sha512 } from '@noble/hashes/sha512';
import { bytesToHex } from '@noble/hashes/utils';
import { fromBase64Url } from './crypto';
import { attestationChallenge, type DeviceIdentity } from './identity';

/**
 * Android Key Attestation 驗證（#59 家庭規則「新裝置加入需要硬體證明」），手機上離線完成：
 * 1. 憑證鏈逐張驗簽（ECDSA P-256／P-384／P-521、RSA PKCS#1 v1.5），根憑證公鑰必須是 Google 硬體證明根（釘選）
 * 2. 只有葉憑證可以有證明擴充（1.3.6.1.4.1.11129.2.1.17）；中間憑證有就拒絕
 * 3. KeyDescription：attestationSecurityLevel 與 keyMintSecurityLevel 都是 TEE（1）或 StrongBox（2）、
 *    challenge＝SHA-256(attest|v1|家庭|裝置|X25519 公鑰)、hardwareEnforced 的 origin＝GENERATED（金鑰在晶片內產生）
 * 4. 葉憑證公鑰＝身分紀錄上的公鑰
 * 撤銷清單（Google attestation status）有網路時另外查（revokedSerials），不影響離線驗證。
 */

// ── DER ─────────────────────────────────────────────
interface Tlv {
  /** 類別（0 universal、2 context）、是否 constructed、標籤號 */
  cls: number;
  constructed: boolean;
  tag: number;
  /** 整個 TLV 與內容 */
  all: Uint8Array;
  value: Uint8Array;
}

function readTlv(buf: Uint8Array, off: number): { tlv: Tlv; next: number } {
  if (off + 2 > buf.length) throw new Error('DER 長度不正確');
  const start = off;
  const b0 = buf[off++];
  const cls = b0 >> 6;
  const constructed = (b0 & 0x20) !== 0;
  let tag = b0 & 0x1f;
  if (tag === 0x1f) {
    tag = 0;
    for (let i = 0; ; i++) {
      if (i > 4 || off >= buf.length) throw new Error('DER 標籤不正確');
      const b = buf[off++];
      tag = tag * 128 + (b & 0x7f);
      if (!(b & 0x80)) break;
    }
  }
  let len = buf[off++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4) throw new Error('DER 長度不正確');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[off++];
  }
  if (off + len > buf.length) throw new Error('DER 長度不正確');
  return { tlv: { cls, constructed, tag, all: buf.subarray(start, off + len), value: buf.subarray(off, off + len) }, next: off + len };
}

const parse = (buf: Uint8Array): Tlv => {
  const r = readTlv(buf, 0);
  if (r.next !== buf.length) throw new Error('DER 有多餘的資料');
  return r.tlv;
};

function kids(t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let off = 0; off < t.value.length;) {
    const r = readTlv(t.value, off);
    out.push(r.tlv);
    off = r.next;
  }
  return out;
}

function oid(t: Tlv): string {
  if (t.cls !== 0 || t.tag !== 6) throw new Error('不是 OID');
  const v = t.value;
  const parts: number[] = [Math.floor(v[0] / 40), v[0] % 40];
  let n = 0;
  for (let i = 1; i < v.length; i++) {
    n = n * 128 + (v[i] & 0x7f);
    if (!(v[i] & 0x80)) { parts.push(n); n = 0; }
  }
  return parts.join('.');
}

const int = (t: Tlv): bigint => {
  if (t.cls !== 0 || (t.tag !== 2 && t.tag !== 10)) throw new Error('不是整數');
  return BigInt(`0x${bytesToHex(t.value) || '0'}`);
};

const bitString = (t: Tlv): Uint8Array => {
  if (t.cls !== 0 || t.tag !== 3 || t.value[0] !== 0) throw new Error('不是 BIT STRING');
  return t.value.subarray(1);
};

function time(t: Tlv): number {
  const s = new TextDecoder().decode(t.value);
  const m = t.tag === 23 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  if (!m) throw new Error('時間格式不正確');
  const y = t.tag === 23 ? (Number(m[1]) >= 50 ? 1900 : 2000) + Number(m[1]) : Number(m[1]);
  return Date.UTC(y, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

// ── X.509 ─────────────────────────────────────────────
export interface ParsedCert {
  tbs: Uint8Array;
  sigAlg: string;
  sig: Uint8Array;
  serialHex: string;
  issuer: Uint8Array;
  subject: Uint8Array;
  notBefore: number;
  notAfter: number;
  spki: Uint8Array;
  keyAlg: string;
  /** EC：曲線 OID；RSA：null */
  curve: string | null;
  /** EC：公鑰點；RSA：RSAPublicKey DER */
  key: Uint8Array;
  extensions: Record<string, Uint8Array>;
}

const EXT_ATTESTATION = '1.3.6.1.4.1.11129.2.1.17';
const OID = {
  ecPublicKey: '1.2.840.10045.2.1',
  rsa: '1.2.840.113549.1.1.1',
  p256: '1.2.840.10045.3.1.7',
  p384: '1.3.132.0.34',
  p521: '1.3.132.0.35',
  ecdsaSha256: '1.2.840.10045.4.3.2',
  ecdsaSha384: '1.2.840.10045.4.3.3',
  ecdsaSha512: '1.2.840.10045.4.3.4',
  rsaSha256: '1.2.840.113549.1.1.11',
  rsaSha384: '1.2.840.113549.1.1.12',
  rsaSha512: '1.2.840.113549.1.1.13',
};

export function parseCert(der: Uint8Array): ParsedCert {
  const [tbsT, algT, sigT] = kids(parse(der));
  const t = kids(tbsT);
  let i = 0;
  if (t[0].cls === 2 && t[0].tag === 0) i++;
  const serial = t[i++];
  i++; // signature algorithm（與外層相同）
  const issuer = t[i++];
  const validity = kids(t[i++]);
  const subject = t[i++];
  const spkiT = t[i++];
  const [keyAlgT, keyBits] = kids(spkiT);
  const keyAlgK = kids(keyAlgT);
  const extensions: Record<string, Uint8Array> = {};
  for (; i < t.length; i++) {
    if (t[i].cls === 2 && t[i].tag === 3) {
      for (const e of kids(kids(t[i])[0])) {
        const ek = kids(e);
        const id = oid(ek[0]);
        if (extensions[id]) throw new Error('重複的擴充');
        extensions[id] = ek[ek.length - 1].value;
      }
    }
  }
  const keyAlg = oid(keyAlgK[0]);
  return {
    tbs: tbsT.all, sigAlg: oid(kids(algT)[0]), sig: bitString(sigT),
    serialHex: bytesToHex(serial.value).replace(/^(00)+(?=.)/, ''),
    issuer: issuer.all, subject: subject.all,
    notBefore: time(validity[0]), notAfter: time(validity[1]),
    spki: spkiT.all, keyAlg, curve: keyAlg === OID.ecPublicKey && keyAlgK[1]?.tag === 6 ? oid(keyAlgK[1]) : null,
    key: bitString(keyBits), extensions,
  };
}

const DIGEST_INFO: Record<string, string> = {
  sha256: '3031300d060960864801650304020105000420',
  sha384: '3041300d060960864801650304020205000430',
  sha512: '3051300d060960864801650304020305000440',
};

function modPow(b: bigint, e: bigint, m: bigint): bigint {
  let r = 1n;
  b %= m;
  for (; e > 0n; e >>= 1n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
  }
  return r;
}

function rsaVerify(keyDer: Uint8Array, hashName: 'sha256' | 'sha384' | 'sha512', digest: Uint8Array, sig: Uint8Array): boolean {
  const [nT, eT] = kids(parse(keyDer));
  const n = int(nT);
  const e = int(eT);
  const k = Math.ceil(n.toString(16).length / 2);
  if (sig.length !== k || k < 256) return false; // 至少 2048 位元
  const m = modPow(BigInt(`0x${bytesToHex(sig)}`), e, n);
  const em = m.toString(16).padStart(k * 2, '0');
  const t = DIGEST_INFO[hashName] + bytesToHex(digest);
  const ps = k * 2 - 6 - t.length;
  if (ps < 16) return false;
  return em === `0001${'f'.repeat(ps)}00${t}`;
}

/** 用 issuer 的公鑰驗 cert 的簽章 */
export function verifyCertSignature(cert: ParsedCert, issuer: ParsedCert): boolean {
  try {
    const h = { [OID.ecdsaSha256]: 'sha256', [OID.rsaSha256]: 'sha256', [OID.ecdsaSha384]: 'sha384', [OID.rsaSha384]: 'sha384', [OID.ecdsaSha512]: 'sha512', [OID.rsaSha512]: 'sha512' }[cert.sigAlg] as 'sha256' | 'sha384' | 'sha512' | undefined;
    if (!h) return false;
    const digest = h === 'sha256' ? sha256(cert.tbs) : h === 'sha384' ? sha384(cert.tbs) : sha512(cert.tbs);
    const ecdsa = cert.sigAlg.startsWith('1.2.840.10045.4.3.');
    if (ecdsa) {
      if (issuer.keyAlg !== OID.ecPublicKey) return false;
      const curve = issuer.curve === OID.p256 ? p256 : issuer.curve === OID.p384 ? p384 : issuer.curve === OID.p521 ? p521 : null;
      if (!curve) return false;
      const s = curve.Signature.fromDER(cert.sig).toCompactRawBytes();
      return curve.verify(s, digest, issuer.key, { lowS: false });
    }
    if (issuer.keyAlg !== OID.rsa) return false;
    return rsaVerify(issuer.key, h, digest, cert.sig);
  } catch {
    return false;
  }
}

// ── KeyDescription ─────────────────────────────────────────────
export type SecurityLevelName = 'software' | 'tee' | 'strongbox';
const LEVEL: Record<number, SecurityLevelName> = { 0: 'software', 1: 'tee', 2: 'strongbox' };

export interface KeyDescription {
  attestationVersion: number;
  attestationLevel: SecurityLevelName;
  keyMintLevel: SecurityLevelName;
  challenge: Uint8Array;
  /** hardwareEnforced 的 origin（0＝GENERATED）；沒有＝null */
  hwOrigin: number | null;
  /** rootOfTrust（只回報，不強制）：開機鎖定、驗證開機狀態（0＝Verified） */
  deviceLocked: boolean | null;
  verifiedBoot: number | null;
}

const authTag = (list: Tlv, tag: number): Tlv | undefined => kids(list).find((x) => x.cls === 2 && x.tag === tag);

export function parseKeyDescription(ext: Uint8Array): KeyDescription {
  const k = kids(parse(ext));
  if (k.length < 8) throw new Error('KeyDescription 欄位不足');
  const hw = k[7];
  const origin = authTag(hw, 702);
  const rot = authTag(hw, 704);
  const rotK = rot ? kids(kids(rot)[0]) : null;
  return {
    attestationVersion: Number(int(k[0])),
    attestationLevel: LEVEL[Number(int(k[1]))] ?? 'software',
    keyMintLevel: LEVEL[Number(int(k[3]))] ?? 'software',
    challenge: k[4].value,
    hwOrigin: origin ? Number(int(kids(origin)[0])) : null,
    deviceLocked: rotK && rotK[1] ? rotK[1].value[0] !== 0 : null,
    verifiedBoot: rotK && rotK[2] ? Number(int(rotK[2])) : null,
  };
}

// ── 憑證鏈 ─────────────────────────────────────────────
/** Google 硬體證明根憑證的公鑰（SubjectPublicKeyInfo，base64）：RSA-4096（2022–2042）、ECDSA P-384（2025–2035） */
export const GOOGLE_ATTESTATION_ROOTS: string[] = [
  'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAr7bHgiuxpwHsK7Qui8xUFmOr75gvMsd/dTEDDJdSSxtf6An7xyqpRR90PL2abxM1dEqlXnf2tqw1Ne4Xwl5jlRfdnJLmN0pTy/4lj4/7tv0Sk3iiKkypnEUtR6WfMgH0QZfKHM1+di+y9TFRtv6y//0rb+T+W8a9nsNL/ggjnar86461qO0rOs2cXjp3kOG1FEJ5MVmFmBGtnrKpa73XpXyTqRxB/M0n1n/W9nGqC4FSYa04T6N5RIZGBN2z2MT5IKGbFlbC8UrW0DxW7AYImQQcHtGl/m00QLVWutHQoVJYnFPlXTcHYvASLu+RhhsbDmxMgJJ0mcDpvsC4PjvB+TxywElgS70vE0XmLD+OJtvsBslHZvPBKCOdT0MS+tgSOIfga+z1Z1g7+DVagf7quvmag8jfPioyKvxnK/EgsTUVi2ghzq8wm27ud/mIM7AY2qEORR8Go3TVB4HzWQgpZrt3i5MIlCaY504LzSRiigHCzAPlHws+W0rB5N+er5/2pJKnfBSDiCiFAVtCLOZ7gLiMm0jhO2B6tUXHI/+MRPjy02i59lINMRRev56GKtcd9qO/0kUJWdZTdA2XoS82ixPvZtXQpUpuL12ab+9EaDK8Z4RHJYYfCT3Q5vNAXaiWQ+8PTWm2QgBR/bkwSWc+NpUFgNPN9PvQi8WEg5UmAGMCAwEAAQ==',
  'MHYwEAYHKoZIzj0CAQYFK4EEACIDYgAEI9ojcU7fPlsFCjxy6IRqzgeOoK0b+YsV9FPQywiyw8EQRTkJ9u3qwfnI4DGoSLlBqClTXJfgfCcZvs60FikNMHnu4fkRzObfgDkU2KNXezT9/RQ+XvNslxPHrHCowhGr',
];

const b64ToBytes = (s: string) => fromBase64Url(s.replace(/\+/g, '-').replace(/\//g, '_'));
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export type AttestationResult =
  | { ok: true; level: 'tee' | 'strongbox'; serials: string[]; description: KeyDescription }
  | { ok: false; reason: string };

/** 時間容許誤差（手機時間不準） */
const CLOCK_SLACK_MS = 24 * 60 * 60 * 1000;

/**
 * 驗證一條憑證鏈（DER base64url，葉 → 根）：challenge 與葉公鑰要符合；roots＝信任的根公鑰（SPKI base64，預設 Google）。
 */
export function verifyAttestationChain(chain: string[], expect: { challenge: Uint8Array; publicKey: Uint8Array }, opts: { roots?: string[]; now?: number } = {}): AttestationResult {
  const now = opts.now ?? Date.now();
  if (!Array.isArray(chain) || chain.length < 2 || chain.length > 10) return { ok: false, reason: '憑證鏈長度不正確' };
  let certs: ParsedCert[];
  try {
    certs = chain.map((c) => parseCert(b64ToBytes(c)));
  } catch {
    return { ok: false, reason: '憑證格式錯誤' };
  }
  for (let i = 0; i < certs.length; i++) {
    const c = certs[i];
    if (now + CLOCK_SLACK_MS < c.notBefore || now - CLOCK_SLACK_MS > c.notAfter) return { ok: false, reason: '憑證已過期或尚未生效' };
    const issuer = certs[i + 1] ?? c;
    if (!sameBytes(c.issuer, issuer.subject)) return { ok: false, reason: '憑證鏈不連續' };
    if (!verifyCertSignature(c, issuer)) return { ok: false, reason: '憑證簽章驗證失敗' };
    if (i > 0 && c.extensions[EXT_ATTESTATION]) return { ok: false, reason: '中間憑證不應有證明擴充' };
  }
  const root = certs[certs.length - 1];
  const roots = (opts.roots ?? GOOGLE_ATTESTATION_ROOTS).map(b64ToBytes);
  if (!roots.some((r) => sameBytes(r, root.spki))) return { ok: false, reason: '根憑證不是 Google 硬體證明根' };
  const leaf = certs[0];
  const ext = leaf.extensions[EXT_ATTESTATION];
  if (!ext) return { ok: false, reason: '沒有證明擴充' };
  let d: KeyDescription;
  try {
    d = parseKeyDescription(ext);
  } catch {
    return { ok: false, reason: '證明內容格式錯誤' };
  }
  if (d.attestationLevel === 'software' || d.keyMintLevel === 'software') return { ok: false, reason: '金鑰不在安全晶片內（軟體金鑰庫）' };
  if (!sameBytes(d.challenge, expect.challenge)) return { ok: false, reason: '證明的 challenge 不符（不是這台裝置或這個家庭）' };
  if (d.hwOrigin !== 0) return { ok: false, reason: '金鑰不是在安全晶片內產生' };
  if (leaf.keyAlg !== OID.ecPublicKey || leaf.curve !== OID.p256 || !sameBytes(leaf.key, expect.publicKey)) return { ok: false, reason: '證明的公鑰與身分金鑰不符' };
  return { ok: true, level: d.attestationLevel === 'strongbox' && d.keyMintLevel === 'strongbox' ? 'strongbox' : 'tee', serials: certs.map((c) => c.serialHex), description: d };
}

/** 裝置身分的硬體證明：簽章與金鑰協商兩把都要通過 */
export function verifyIdentityAttestation(householdId: string, r: DeviceIdentity, opts: { roots?: string[]; now?: number } = {}): AttestationResult {
  if (!r.hw || !r.attest) return { ok: false, reason: '沒有硬體證明' };
  const challenge = attestationChallenge(householdId, r.deviceId, r.devicePub);
  const a = verifyAttestationChain(r.attest.sign, { challenge, publicKey: fromBase64Url(r.sign) }, opts);
  if (!a.ok) return a;
  const b = verifyAttestationChain(r.attest.agree, { challenge, publicKey: fromBase64Url(r.agree) }, opts);
  if (!b.ok) return b;
  return { ok: true, level: a.level === 'strongbox' && b.level === 'strongbox' ? 'strongbox' : 'tee', serials: [...new Set([...a.serials, ...b.serials])], description: a.description };
}

/**
 * 撤銷清單（https://android.googleapis.com/attestation/status 的 JSON）：回傳被撤銷或停用的序號（小寫 hex）。
 * 有網路時才查；查不到不影響離線驗證結果。
 */
export function revokedSerials(status: unknown): Set<string> {
  const out = new Set<string>();
  const entries = (status as { entries?: Record<string, { status?: string }> } | null)?.entries;
  if (!entries || typeof entries !== 'object') return out;
  for (const [k, v] of Object.entries(entries)) if (v && (v.status === 'REVOKED' || v.status === 'SUSPENDED')) out.add(k.toLowerCase().replace(/^0+(?=.)/, ''));
  return out;
}
