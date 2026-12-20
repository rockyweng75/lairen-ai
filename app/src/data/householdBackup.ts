import { BACKUP_PARTS, BACKUP_VERSION, restoreGaps, type BackupPart, type HouseholdBackup, type HouseholdBackupExtras, type InvitePayload } from '@home/shared';
import { loadCircles, resetCirclesCache, saveCircles, type CircleState } from '../modules/inventory/circles';
import type { Profile } from './localStore';
import { persist } from './persist';
import { readSecret, writeSecret } from './secrets';
import { personalRing, withRing, type HouseholdSecret } from './syncManager';

/**
 * 加密匯出家庭金鑰（#56）的內容對應：只放換手機需要的金鑰，不含裝置私鑰、配對碼與待完成的換金鑰。
 * issue 112 備份 v2：擁有者勾選是否放入自備金鑰（ai.online、life.keys）與親友圈（circles，只限這個家庭）；
 * App 內 PIN、App 鎖、模組上鎖設定一律不放。
 */
export interface BackupExtrasInput {
  online?: unknown;
  lifeKeys?: unknown;
  circles?: CircleState[];
}

/** 備份碼超過這個長度就不顯示 QR Code（QR 容量約 2,300 字元），改用分享或複製文字 */
export const BACKUP_QR_MAX = 2000;

const hasValue = (v: unknown) => v != null && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length);

export function buildBackup(p: Profile, sec: HouseholdSecret, householdName: string, now = new Date(), opts: { parts?: readonly BackupPart[]; extras?: BackupExtrasInput } = {}): HouseholdBackup {
  if (!p.householdId) throw new Error('還沒有加入家庭');
  const ring = personalRing(sec, p.personalKey);
  const parts = (opts.parts ?? []).filter((x) => (BACKUP_PARTS as readonly string[]).includes(x));
  const ex = opts.extras ?? {};
  const circles = (ex.circles ?? []).filter((c) => c.householdId === p.householdId).map(({ errors: _e, ...c }) => c);
  const extras: HouseholdBackupExtras = {
    ...(parts.includes('byok') && hasValue(ex.online) ? { online: ex.online } : {}),
    ...(parts.includes('byok') && hasValue(ex.lifeKeys) ? { lifeKeys: ex.lifeKeys } : {}),
    ...(parts.includes('circles') && circles.length ? { circles } : {}),
  };
  return {
    v: BACKUP_VERSION, householdId: p.householdId, name: householdName, memberId: p.memberId,
    key: sec.key, epoch: sec.epoch, keys: { ...sec.keys }, sync: sec.sync,
    ...(ring.version ? { personal: { version: ring.version, keys: { ...ring.keys } } } : {}),
    ...(p.personalKey ? { ownPersonalKey: p.personalKey } : {}),
    createdAt: now.toISOString(),
    included: [...parts],
    extras,
  };
}

/** 讀這台的自備金鑰與親友圈（給 buildBackup） */
export async function collectBackupExtras(): Promise<BackupExtrasInput> {
  const [online, lifeKeys, circles] = await Promise.all([
    readSecret<unknown>('ai.online').catch(() => null),
    readSecret<unknown>('life.keys').catch(() => null),
    loadCircles().catch(() => ({ circles: [] as CircleState[] })),
  ]);
  return { online: online ?? undefined, lifeKeys: lifeKeys ?? undefined, circles: circles.circles };
}

/** 還原：當成「以同一位成員加入」的邀請，加上個人帳金鑰環 */
export function restorePlan(b: HouseholdBackup): { invite: InvitePayload; secret: HouseholdSecret; ownPersonalKey?: string } {
  const invite: InvitePayload = { v: 1, householdId: b.householdId, name: b.name, key: b.key, epoch: b.epoch, keys: b.keys, sync: b.sync, member: b.memberId };
  const base: HouseholdSecret = { key: b.key, epoch: b.epoch, keys: { ...b.keys, [b.epoch]: b.key }, sync: b.sync };
  return { invite, secret: b.personal?.version ? withRing(base, b.personal) : base, ...(b.ownPersonalKey ? { ownPersonalKey: b.ownPersonalKey } : {}) };
}

/** 還原後的提示（需重新設定的項目）：存在這台，顯示一次後清除 */
export const RESTORE_NOTICE_KEY = 'backup.restoreNotice';
export interface RestoreNotice { gaps: string[]; restored: string[]; at: string }

/**
 * 還原備份裡的自備金鑰與親友圈（只寫進這台的加密區，不寫變更紀錄）。
 * 這台已經有的自備金鑰不覆蓋；親友圈依 id 合併（已存在的不動），歸屬改成還原的家庭。
 * 回傳需要重新設定的項目，並存成一次性的提示。
 */
export async function applyBackupExtras(b: HouseholdBackup, now = new Date()): Promise<RestoreNotice> {
  const ex = b.extras ?? {};
  const restored: string[] = [];
  if (hasValue(ex.online) && !(await readSecret<unknown>('ai.online').catch(() => null))) { await writeSecret('ai.online', ex.online); restored.push('線上模型金鑰'); }
  if (hasValue(ex.lifeKeys) && !hasValue(await readSecret<unknown>('life.keys').catch(() => null))) { await writeSecret('life.keys', ex.lifeKeys); restored.push('生活資訊金鑰'); }
  if (Array.isArray(ex.circles) && ex.circles.length) {
    resetCirclesCache();
    const cur = await loadCircles();
    const add = (ex.circles as CircleState[])
      .filter((c) => c && typeof c.id === 'string' && c.ring && c.keys && !cur.circles.some((x) => x.id === c.id && x.householdId === b.householdId))
      .map((c) => ({ ...c, householdId: b.householdId }));
    if (add.length) { await saveCircles({ circles: [...cur.circles, ...add] }); restored.push(`親友圈 ${add.length} 個`); }
  }
  const notice: RestoreNotice = { gaps: restoreGaps(b), restored, at: now.toISOString() };
  await persist.write(RESTORE_NOTICE_KEY, notice).catch(() => undefined);
  return notice;
}

