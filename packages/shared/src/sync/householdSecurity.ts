import { isPrivateHost } from '../security';
import type { SyncConfig } from './invite';
import { type AttestationResult, verifyIdentityAttestation } from './attestation';
import type { DeviceIdentity } from './identity';

/**
 * 全家共用的安全規則（#59，紀錄 householdRule/security，任一成員可設、經變更紀錄同步）：
 * - requireAttestation「新裝置加入需要硬體證明」：未通過 Key Attestation 的裝置換金鑰時不封裝（除非有人標記「仍然信任」）
 * - trustedSelfHost「信任的自架環境」：同步目的地是自架（私有網段，或這台標記為自架）時，放寬傳輸與驗證，
 *   不影響資料加密（本機加密、端對端加密、自備金鑰白名單、記錄遮罩都不變）
 * 同步網址只存在裝置，不寫進紀錄；每台裝置各自判斷自己的網址是否符合。
 */
export interface HouseholdSecurityRule {
  requireAttestation: boolean;
  trustedSelfHost: boolean;
  /** 使用者決定「仍然信任」的未驗證裝置（裝置 id） */
  allowUnverified: string[];
}

export const HOUSEHOLD_RULE_ID = 'security';
export const DEFAULT_HOUSEHOLD_RULE: HouseholdSecurityRule = { requireAttestation: false, trustedSelfHost: false, allowUnverified: [] };

export function normalizeHouseholdRule(raw: unknown): HouseholdSecurityRule {
  const r = (raw ?? {}) as Partial<HouseholdSecurityRule> & { isDeleted?: boolean };
  if (!raw || r.isDeleted) return { ...DEFAULT_HOUSEHOLD_RULE };
  return {
    requireAttestation: r.requireAttestation === true,
    trustedSelfHost: r.trustedSelfHost === true,
    allowUnverified: Array.isArray(r.allowUnverified) ? [...new Set(r.allowUnverified.filter((x): x is string => typeof x === 'string'))] : [],
  };
}

/** 這台的同步目的地是否算自架：家裡的中繼，且網址是私有網段或這台標記為自架 */
export function selfHostEligible(sync: SyncConfig | null | undefined, marked = false): boolean {
  if (sync?.kind !== 'relay') return false;
  try {
    return isPrivateHost(new URL(sync.url).hostname) || marked;
  } catch {
    return false;
  }
}

/** 「信任的自架環境」在這台實際生效 */
export const trustedSelfHostActive = (rule: HouseholdSecurityRule, sync: SyncConfig | null | undefined, marked = false) => rule.trustedSelfHost && selfHostEligible(sync, marked);

/** 「基本」等級可選：沒設定同步，或自架（私有網段或標記為自架）；Google 雲端硬碟與公網中繼不行 */
export const basicLevelAllowed = (sync: SyncConfig | null | undefined, marked = false) => !sync || selfHostEligible(sync, marked);

/** 邀請碼有效期限：一般 15 分鐘；信任的自架環境可延長到 1 或 24 小時 */
export const INVITE_LONG_TTL_MS = 24 * 60 * 60 * 1000;
export const INVITE_TTL_CHOICES = [15 * 60 * 1000, 60 * 60 * 1000, INVITE_LONG_TTL_MS] as const;

export interface DeviceTrust {
  deviceId: string;
  member: string;
  /** verified＝通過硬體證明；unverified＝沒有或沒通過 */
  status: 'verified' | 'unverified';
  level?: 'tee' | 'strongbox';
  reason?: string;
  /** 有人標記「仍然信任」 */
  allowed: boolean;
}

/**
 * 全家每台裝置的硬體證明狀態（成員資料上、沒被移除的裝置）。
 * identities＝可用的身分紀錄（identityMap）；revoked＝撤銷清單的序號（有網路時才有）。
 */
export function deviceTrust(input: {
  householdId: string;
  members: Array<{ id: string; isDeleted?: boolean; devices?: Record<string, string> }>;
  identities: Record<string, DeviceIdentity>;
  rule: HouseholdSecurityRule;
  revokedDevices?: Set<string>;
  revoked?: Set<string>;
  roots?: string[];
  now?: number;
}): DeviceTrust[] {
  const out: DeviceTrust[] = [];
  for (const m of input.members) {
    if (m.isDeleted) continue;
    for (const deviceId of Object.keys(m.devices ?? {})) {
      if (input.revokedDevices?.has(deviceId)) continue;
      const id = input.identities[deviceId];
      const allowed = input.rule.allowUnverified.includes(deviceId);
      const r: AttestationResult = id ? verifyIdentityAttestation(input.householdId, id, { roots: input.roots, now: input.now }) : { ok: false, reason: '沒有安全晶片身分金鑰（不是「最高」等級）' };
      if (r.ok && input.revoked && r.serials.some((s) => input.revoked!.has(s))) out.push({ deviceId, member: m.id, status: 'unverified', reason: '證明憑證已被 Google 撤銷', allowed });
      else if (r.ok) out.push({ deviceId, member: m.id, status: 'verified', level: r.level, allowed });
      else out.push({ deviceId, member: m.id, status: 'unverified', reason: r.reason, allowed });
    }
  }
  return out;
}

/** 換金鑰時要排除的裝置：規則開啟、信任的自架環境沒有生效時，未驗證且沒標記「仍然信任」的裝置 */
export function attestationExclusions(trust: DeviceTrust[], rule: HouseholdSecurityRule, selfHostActive: boolean): string[] {
  if (!rule.requireAttestation || selfHostActive) return [];
  return trust.filter((t) => t.status === 'unverified' && !t.allowed).map((t) => t.deviceId);
}

export interface Protection {
  key: string;
  label: string;
  on: boolean;
  detail: string;
}

/** 設定頁「目前實際生效的保護」 */
export function effectiveProtections(input: {
  platform: 'web' | 'native';
  level: 'basic' | 'standard' | 'enhanced' | 'highest';
  rule: HouseholdSecurityRule;
  sync: SyncConfig | null | undefined;
  marked?: boolean;
  signedOnly?: boolean | null;
}): Protection[] {
  const trusted = trustedSelfHostActive(input.rule, input.sync, input.marked);
  const relay = input.sync?.kind === 'relay';
  const http = input.sync?.kind === 'relay' && input.sync.url.startsWith('http://');
  return [
    { key: 'local', label: '手機本機資料加密', on: input.level !== 'basic', detail: input.level === 'basic' ? '「基本」等級：資料快取不加密（金鑰與權杖仍加密）' : '資料與金鑰都加密保存' },
    { key: 'secrets', label: '金鑰、權杖與自備金鑰加密保存', on: true, detail: '每個等級都加密（不可關）' },
    { key: 'e2e', label: '同步資料端對端加密', on: true, detail: '同步目的地只存密文（不可關）' },
    { key: 'chip', label: '安全晶片身分金鑰', on: input.level === 'highest', detail: input.level === 'highest' ? '家庭金鑰要這台的安全晶片才解得開' : '「最高」等級才有' },
    ...(relay ? [{ key: 'signed', label: '只接受裝置簽章的同步請求', on: !!input.signedOnly, detail: input.signedOnly ? '只有權杖的請求一律拒絕' : trusted ? '信任的自架環境：不要求' : '未開啟（可在「同步簽章」開啟）' }] : []),
    { key: 'attest', label: '新裝置需要硬體證明', on: input.rule.requireAttestation && !trusted, detail: !input.rule.requireAttestation ? '未開啟' : trusted ? '信任的自架環境：不要求' : '未驗證的裝置換金鑰時拿不到新金鑰' },
    ...(http ? [{ key: 'http', label: '同步連線加密（HTTPS）', on: false, detail: trusted ? '私有網段 http://，信任的自架環境不再提示' : '私有網段 http://；中繼 0.4 以上不送同步權杖，但看得到連線時間與流量' }] : []),
    { key: 'invite', label: '邀請碼 15 分鐘內有效', on: !trusted, detail: trusted ? '信任的自架環境：可延長到 24 小時' : '過期自動換新、一次性' },
    ...(input.platform === 'web' ? [{ key: 'web', label: '網頁版', on: false, detail: '只能使用「標準」，較不安全' }] : []),
  ];
}
