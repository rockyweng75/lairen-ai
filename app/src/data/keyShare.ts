import {
  generateKey, KEY_SHARE_LABEL, keyFingerprint, keyShareId, planKeyShare, receiveKeyShares, validSharedSecret,
  type KeyShare, type KeyShareGrant, type KeySharePlan, type KeyShareSecret, type KeyShareService, type LifeKeys, type ReceivedShare,
} from '@home/shared';
import { readSecret, writeSecret } from './secrets';
import { liveRows, type SyncState } from './sync';
import { trustState, removedHere } from './householdRotation';
import { random } from './syncManager';

/**
 * 金鑰分享給家人（#93）App 端。
 * - 擁有者裝置：本機加密區 keyshare.out 記「要分享哪些服務」與上次封裝時金鑰的加鹽指紋（不寫進紀錄）
 * - 收件裝置：解開給這台的封裝，存加密區 keyshare.in（網頁版比照自備金鑰，預設只存本次工作階段）
 * - 使用順序：自己的金鑰 ＞ 家人分享的；每台可關「使用家人分享的金鑰」
 * 金鑰明文只在 keyshare（加密區）與擁有者自己的 life.keys／ai.online／life.entitlement，不進變更紀錄、快照或回報日誌。
 */
export const KEYSHARE_KEY = 'keyshare';
/** 收到的金鑰另外存：網頁版比照自備金鑰（預設只存本次工作階段；關掉分頁後下次同步再從封裝解開） */
export const KEYSHARE_IN_KEY = 'keyshare.in';

export interface KeyShareLocal {
  householdId: string | null;
  /** 收到的金鑰（只在這台） */
  in: ReceivedShare[];
  /** 有效分享但還沒有給這台的封裝（等擁有者裝置補封） */
  waiting: Array<{ shareId: string; service: KeyShareService; owner: string }>;
  /** 這台不使用家人分享的金鑰 */
  optOut: boolean;
  /** 擁有者：要分享的服務與上次封裝時的指紋 */
  out: Partial<Record<KeyShareService, { fingerprint: string | null }>>;
  /** 指紋的鹽（只在這台） */
  salt: string;
}

const EMPTY = (): KeyShareLocal => ({ householdId: null, in: [], waiting: [], optOut: false, out: {}, salt: generateKey(random) });

let cache: KeyShareLocal | null = null;
const listeners = new Set<() => void>();
export const onKeyShareChange = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export async function loadKeyShare(): Promise<KeyShareLocal> {
  if (cache) return cache;
  const v = await readSecret<Pick<KeyShareLocal, 'householdId' | 'optOut' | 'out' | 'salt'>>(KEYSHARE_KEY).catch(() => null);
  const r = await readSecret<Pick<KeyShareLocal, 'householdId' | 'in' | 'waiting'>>(KEYSHARE_IN_KEY).catch(() => null);
  const base = { ...EMPTY(), ...(v ?? {}) };
  cache = r && r.householdId === base.householdId ? { ...base, in: r.in ?? [], waiting: r.waiting ?? [] } : base;
  if (!v) await writeSecret(KEYSHARE_KEY, { householdId: cache.householdId, optOut: cache.optOut, out: cache.out, salt: cache.salt }).catch(() => null);
  return cache;
}
export async function saveKeyShare(v: KeyShareLocal): Promise<void> {
  const prev = cache;
  cache = v;
  if (!prev || prev.householdId !== v.householdId || prev.optOut !== v.optOut || prev.salt !== v.salt || JSON.stringify(prev.out) !== JSON.stringify(v.out)) {
    await writeSecret(KEYSHARE_KEY, { householdId: v.householdId, optOut: v.optOut, out: v.out, salt: v.salt });
  }
  await writeSecret(KEYSHARE_IN_KEY, v.in.length || v.waiting.length ? { householdId: v.householdId, in: v.in, waiting: v.waiting } : null);
  listeners.forEach((cb) => { try { cb(); } catch { /* 單一畫面錯誤不影響其他 */ } });
}
/** 測試用 */
export const resetKeyShareCache = () => { cache = null; };

/** 這台目前能用的家人分享金鑰（關閉「使用家人分享的金鑰」時為空） */
export function usableShares(local: KeyShareLocal, householdId: string | null | undefined): ReceivedShare[] {
  if (local.optOut || !householdId || local.householdId !== householdId) return [];
  return local.in.filter((r) => validSharedSecret(r.service, r.secret, r.hosts));
}

/** 生活資訊金鑰：自己的優先，沒有才用家人分享的；sharedBy＝用到家人分享的服務（成員 id） */
export function mergeLifeKeys(own: LifeKeys, shares: ReceivedShare[]): { keys: LifeKeys; sharedBy: Partial<Record<'tdx' | 'cwa' | 'openMeteo', string>> } {
  const keys: LifeKeys = { ...own };
  const sharedBy: Partial<Record<'tdx' | 'cwa' | 'openMeteo', string>> = {};
  for (const r of shares) {
    if (r.service === 'tdx' && !own.tdx) { keys.tdx = { ...(r.secret as { clientId: string; clientSecret: string }) }; sharedBy.tdx = r.owner; }
    if (r.service === 'cwa' && !own.cwa) { keys.cwa = r.secret as string; sharedBy.cwa = r.owner; }
    if (r.service === 'openMeteo' && !own.openMeteo) { keys.openMeteo = r.secret as string; sharedBy.openMeteo = r.owner; }
  }
  return { keys, sharedBy };
}

// 擁有者自己的金鑰改了（存檔、清除）：重新檢查要不要換版本或停止分享
const ownListeners = new Set<() => void>();
export const onOwnKeyChange = (cb: () => void) => { ownListeners.add(cb); return () => { ownListeners.delete(cb); }; };
export const emitOwnKeyChange = () => ownListeners.forEach((cb) => { try { cb(); } catch { /* 忽略 */ } });

/** 讀這台自己的金鑰（直接讀加密區，不經 life／onlineModel，避免循環相依） */
export async function loadOwnSecrets(): Promise<OwnSecrets> {
  const [life, ai, ent] = await Promise.all([
    readSecret<LifeKeys>('life.keys').catch(() => null),
    readSecret<OwnSecrets['ai']>('ai.online').catch(() => null),
    readSecret<{ code?: string }>('life.entitlement').catch(() => null),
  ]);
  return { life: life ?? {}, ai: ai ?? null, unlockCode: typeof ent?.code === 'string' ? ent.code : null };
}

/** 擁有者這台的金鑰內容（給封裝用） */
export interface OwnSecrets {
  life: LifeKeys;
  ai: { provider: string; apiKey: string; model: string; baseUrl?: string; boundHost?: string | null } | null;
  unlockCode: string | null;
}
export function ownSecretFor(service: KeyShareService, own: OwnSecrets): KeyShareSecret | null {
  switch (service) {
    case 'tdx': return own.life.tdx?.clientId && own.life.tdx.clientSecret ? { service, value: { clientId: own.life.tdx.clientId, clientSecret: own.life.tdx.clientSecret } } : null;
    case 'cwa': return own.life.cwa ? { service, value: own.life.cwa } : null;
    case 'openMeteo': return own.life.openMeteo ? { service, value: own.life.openMeteo } : null;
    case 'unlock': return own.unlockCode ? { service, value: own.unlockCode } : null;
    case 'ai': {
      const a = own.ai;
      if (!a?.apiKey || !a.boundHost) return null;
      return { service, value: { provider: a.provider, apiKey: a.apiKey, model: a.model, baseUrl: a.baseUrl ?? '', boundHost: a.boundHost } };
    }
  }
}

export const shareRows = (s: SyncState) => liveRows<KeyShare & { id: string }>(s, 'keyShare');
export const grantRows = (s: SyncState) => liveRows<KeyShareGrant & { id: string }>(s, 'keyShareGrant');

export interface Me { member: string; deviceId: string; privateKey: string; publicKey: string }

/**
 * 同步後的整理（純函式＋本機狀態）：
 * 1. 收件：重算這台能用的分享（撤銷、被移除、版本更新沒給這台 → 刪除本機副本）
 * 2. 擁有者：要分享的服務若金鑰被清除 → 停止分享；指紋變了 → 新版本重新封裝；否則補封給新裝置、刪掉已移除裝置的封裝
 * 回傳要寫的分享紀錄（每個服務一個 Mutation）與新的本機狀態（沒變時 local 原物件）。
 */
export function reconcileKeyShares(input: {
  householdId: string;
  s: SyncState;
  me: Me;
  local: KeyShareLocal;
  own: OwnSecrets;
}): { local: KeyShareLocal; plans: KeySharePlan[] } {
  const { s, me, householdId } = input;
  let local = input.local.householdId === householdId ? input.local : { ...input.local, householdId, in: [], waiting: [], out: {} };
  const { members, revokes } = trustState(s);
  if (removedHere(s, me.member, me.deviceId)) {
    // 這台被移除：刪除收到的金鑰，也不再分享
    const cleared = local.in.length || local.waiting.length || Object.keys(local.out).length ? { ...local, in: [], waiting: [], out: {} } : local;
    return { local: cleared, plans: [] };
  }
  const shares = shareRows(s);
  const grants = grantRows(s);
  const got = receiveKeyShares({ householdId, me, shares, grants, members, revokes });
  const sameIn = JSON.stringify(got.received) === JSON.stringify(local.in) && JSON.stringify(got.waiting) === JSON.stringify(local.waiting);
  if (!sameIn) local = { ...local, in: got.received, waiting: got.waiting };

  const plans: KeySharePlan[] = [];
  const out = { ...local.out };
  let outChanged = false;
  for (const service of Object.keys(local.out) as KeyShareService[]) {
    const existing = (shares.find((x) => x.id === keyShareId(service, me.deviceId)) as KeyShare | undefined) ?? null;
    const secret = ownSecretFor(service, input.own);
    const fp = secret ? keyFingerprint(local.salt, secret) : null;
    let mode: 'start' | 'update' | 'fill' | 'stop';
    if (!secret) mode = 'stop';
    else if (!existing || !existing.active) mode = 'start';
    else if (local.out[service]?.fingerprint !== fp) mode = 'update';
    else mode = 'fill';
    const plan = planKeyShare({ householdId, me, mode, secret, service, existing, grants, members, revokes });
    if (typeof plan === 'string') continue;
    if (plan.changed) plans.push(plan);
    if (mode === 'stop') { delete out[service]; outChanged = true; }
    else if (out[service]?.fingerprint !== fp) { out[service] = { fingerprint: fp }; outChanged = true; }
  }
  if (outChanged) local = { ...local, out };
  return { local, plans };
}

/** 開始或停止分享某個服務（擁有者這台）：回傳要寫的紀錄（null＝沒有要寫） */
export function toggleKeyShare(input: {
  householdId: string;
  s: SyncState;
  me: Me;
  local: KeyShareLocal;
  own: OwnSecrets;
  service: KeyShareService;
  on: boolean;
}): { local: KeyShareLocal; plan: KeySharePlan | null } | string {
  const { s, me, service } = input;
  const { members, revokes } = trustState(s);
  const existing = (shareRows(s).find((x) => x.id === keyShareId(service, me.deviceId)) as KeyShare | undefined) ?? null;
  const secret = ownSecretFor(service, input.own);
  if (input.on && !secret) return '這台還沒有設定這把金鑰';
  const plan = planKeyShare({ householdId: input.householdId, me, mode: input.on ? 'start' : 'stop', secret, service, existing, grants: grantRows(s), members, revokes });
  if (typeof plan === 'string') return plan;
  const out = { ...input.local.out };
  if (input.on) out[service] = { fingerprint: keyFingerprint(input.local.salt, secret!) };
  else delete out[service];
  return { local: { ...input.local, householdId: input.householdId, out }, plan: plan.changed ? plan : null };
}

/** 移除成員或裝置後的提醒（有分享中的金鑰才有）：被移除者收不到之後更新的金鑰，但可能保有目前這把 */
export function removalKeyShareHint(s: SyncState): string | null {
  const active = shareRows(s).filter((x) => x.active);
  if (!active.length) return null;
  const names = [...new Set(active.map((x) => KEY_SHARE_LABEL[x.service].split('（')[0]))].join('、');
  return `分享給家人的金鑰（${names}）：被移除的裝置之後收不到更新，但可能還保有目前這把；建議分享的人到服務商後台換新金鑰（「家人共用金鑰」有前往後台的連結）。`;
}

/** 這台分享出去、仍有效的服務（畫面用） */
export function mySharedServices(s: SyncState, deviceId: string | null | undefined): KeyShareService[] {
  if (!deviceId) return [];
  return shareRows(s).filter((x) => x.active && x.ownerDevice === deviceId).map((x) => x.service);
}
