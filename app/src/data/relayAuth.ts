import { approveRelayDevice, registerRelayDevice, RelayError, relayDevices, relayHealth, removeRelayDevice, setRelaySignedOnly, type RelayDeviceList, type RelaySigner } from '@home/shared';
import { ensureSoftwareIdentity, loadIdentitySigner } from './identity';

/**
 * 同步中繼的裝置簽章（#59）：每個請求由這台的身分金鑰簽（最高等級在安全晶片，其他用加密區的軟體金鑰）。
 * 第一次同步時自行登記公鑰（請求由那把金鑰自己簽）：家庭沒開「只接受簽章」時直接生效；
 * 開了就進入待核准，由家人在已登記的裝置核准。舊版中繼（沒有 /devices）照舊只用權杖。
 * issue 253 中繼 /health 宣告支援權杖證明時，簽章請求不再帶權杖本身（改帶 HMAC 證明）。
 */
type Cfg = { url: string; token: string; householdId: string };
export type RelayDeviceStatus = 'registered' | 'pending' | 'unsupported';

/** 已確認的登記（家庭＋公鑰 → 狀態）；只放記憶體，重開 App 再確認一次（登記可以重送） */
const known = new Map<string, RelayDeviceStatus>();
/** issue 253 中繼是否支援權杖證明（網址 → 支援）；只記成功取得的結果 */
const proofSupport = new Map<string, boolean>();

export async function relaySupportsProof(url: string, f: typeof fetch = fetch): Promise<boolean> {
  const cur = proofSupport.get(url);
  if (cur !== undefined) return cur;
  const h = await relayHealth(url, f).catch(() => null);
  if (!h) return false;
  proofSupport.set(url, h.proof);
  return h.proof;
}

export async function relaySignerFor(deviceId: string, url?: string, f: typeof fetch = fetch): Promise<RelaySigner> {
  const signer = (await loadIdentitySigner()) ?? (await ensureSoftwareIdentity());
  return { deviceId, signer, proof: url ? await relaySupportsProof(url, f) : false };
}

/** 確保這台已在中繼登記；回傳狀態（連不上時丟 RelayError） */
export async function ensureRelayDevice(cfg: Cfg, sign: RelaySigner, f: typeof fetch = fetch): Promise<RelayDeviceStatus> {
  const k = `${cfg.url}|${cfg.householdId}|${sign.deviceId}|${sign.signer.sign}`;
  const cur = known.get(k);
  if (cur === 'registered' || cur === 'unsupported') return cur;
  try {
    const r = await registerRelayDevice({ ...cfg, sign }, { deviceId: sign.deviceId, pub: sign.signer.sign }, f);
    known.set(k, r);
    return r;
  } catch (e) {
    // 舊版中繼沒有這個端點：只用權杖
    if (e instanceof RelayError && (e.status === 404 || e.status === 405)) {
      known.set(k, 'unsupported');
      return 'unsupported';
    }
    throw e;
  }
}

/** 同步時用的簽章設定：已登記才簽（沒登記就簽會被拒）；待核准時也簽（讓中繼回「等待核准」） */
export async function relaySignForSync(cfg: Cfg, deviceId: string, f: typeof fetch = fetch): Promise<RelaySigner | null> {
  const sign = await relaySignerFor(deviceId, cfg.url, f);
  const st = await ensureRelayDevice(cfg, sign, f).catch((e) => {
    if (e instanceof RelayError && e.status === 0) throw e;
    // issue 253 中繼有登記端點但拒絕（例：已被移出、權杖已換）：照樣簽，讓之後的請求回明確的原因；
    // 不退回只用權杖（只接受簽章的家庭會一律拒絕，新版中繼也不該再送權杖本身）
    return e instanceof RelayError && (e.status === 401 || e.status === 403) ? ('rejected' as const) : ('unsupported' as const);
  });
  return st === 'unsupported' ? null : sign;
}

export interface RelaySignState extends RelayDeviceList {
  /** 這台的狀態 */
  me: RelayDeviceStatus;
  myPub: string;
}

export async function relaySignState(cfg: Cfg, deviceId: string, f: typeof fetch = fetch): Promise<RelaySignState> {
  const sign = await relaySignerFor(deviceId, cfg.url, f);
  const me = await ensureRelayDevice(cfg, sign, f);
  if (me !== 'registered') return { me, myPub: sign.signer.sign, signedOnly: me === 'pending', devices: [], pending: [] };
  return { me, myPub: sign.signer.sign, ...(await relayDevices({ ...cfg, sign }, f)) };
}

export async function setSignedOnly(cfg: Cfg, deviceId: string, on: boolean, f: typeof fetch = fetch) {
  await setRelaySignedOnly({ ...cfg, sign: await relaySignerFor(deviceId, cfg.url, f) }, on, f);
}

export async function approveDevice(cfg: Cfg, deviceId: string, target: string, f: typeof fetch = fetch) {
  await approveRelayDevice({ ...cfg, sign: await relaySignerFor(deviceId, cfg.url, f) }, target, f);
}

/** 移除中繼上某台裝置的簽章公鑰（由這台簽章；失敗會丟錯） */
export async function removeDevice(cfg: Cfg, deviceId: string, target: string, f: typeof fetch = fetch) {
  await removeRelayDevice({ ...cfg, sign: await relaySignerFor(deviceId, cfg.url, f) }, target, f);
}

/**
 * 移除成員或裝置時讓它在中繼的公鑰退役（盡力而為；換權杖本來就會讓它失去寫入）。
 * issue 253：退役的公鑰 30 天內只能讀，讓那台收到自己被移除的紀錄後停止同步；之後自動失效
 */
export async function forgetRelayDevices(cfg: Cfg, deviceId: string, targets: string[], f: typeof fetch = fetch) {
  const sign = await relaySignForSync(cfg, deviceId, f).catch(() => null);
  for (const t of targets) await removeRelayDevice({ ...cfg, sign }, t, f, { retire: true }).catch(() => undefined);
}

/** 測試用 */
export function resetRelayAuthCache() {
  known.clear();
  proofSupport.clear();
}
