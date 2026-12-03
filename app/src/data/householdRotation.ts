import { hardwareAgreeKeys, identityMap, localVector, revokedOpFilter, type DeviceIdentity, type HouseholdKeyGrant, type LegacyKeyGrant, type MemberDevices, type Op, type ReceivedKeys, type RevokeMark } from '@home/shared';
import { getRow, liveRows, type SyncState } from './sync';
import type { HouseholdSecret } from './syncManager';

/**
 * 換家庭金鑰與同步權杖（#52）在 App 端的純函式：從本機資料取出判斷用的資料、更新裝置上的祕密。
 * 金鑰與權杖只存在 household.<id>（HouseholdSecret），不寫進變更紀錄。
 */

/** 移除紀錄不能復原：被刪除（例如被移除的裝置自己送出刪除）的也照算 */
const allRevokes = (s: SyncState): RevokeMark[] => Object.values(s.entities.deviceRevoke ?? {}) as unknown as RevokeMark[];

/** 成員（含已刪除）與移除紀錄：判斷封裝的寄件裝置是否可信 */
export function trustState(s: SyncState): { members: MemberDevices[]; revokes: RevokeMark[] } {
  const members = Object.values(s.entities.member ?? {}).map((m) => ({ id: m.id as string, isDeleted: !!m.isDeleted, devices: (m.devices as Record<string, string> | undefined) ?? {} }));
  return { members, revokes: allRevokes(s) };
}

/** 可用的裝置身分（#59：自簽有效、綁定目前的 X25519 公鑰）；建立時 null 欄位視為沒有 */
export function deviceIdentities(s: SyncState, householdId: string): Record<string, DeviceIdentity> {
  const rows = liveRows<DeviceIdentity & { strongBox?: boolean | null; attest?: DeviceIdentity['attest'] | null }>(s, 'deviceIdentity').map(({ strongBox, attest, ...r }) => ({ ...r, ...(strongBox ? { strongBox } : {}), ...(attest ? { attest } : {}) }));
  return identityMap(householdId, rows, trustState(s).members);
}
/** 有硬體身分的裝置 → P-256 金鑰協商公鑰（封裝用 v3） */
export const hardwareAgree = (s: SyncState, householdId: string) => hardwareAgreeKeys(deviceIdentities(s, householdId));

export const householdGrants = (s: SyncState) => liveRows<HouseholdKeyGrant>(s, 'householdKeyGrant');
export const legacyGrants = (s: SyncState) => liveRows<LegacyKeyGrant>(s, 'keyring');

/** 這台裝置不能再同步：被移除（deviceRevoke），或所屬成員已被移出家庭 */
export function removedHere(s: SyncState, memberId: string | null | undefined, deviceId: string | null | undefined): boolean {
  if (!deviceId) return false;
  if (allRevokes(s).some((r) => r.deviceId === deviceId)) return true;
  const m = memberId ? s.entities.member?.[memberId] : undefined;
  return !!m && !!m.isDeleted;
}

/**
 * 被移除裝置的新紀錄過濾：從資料與這批紀錄裡的 deviceRevoke 取得上限（upToSeq）。
 * 每台裝置用同一組規則，所以收到的順序不同也會得到一樣的結果。
 */
export function opFilter(s: SyncState, ops: Op[] = []): (op: Op) => boolean {
  const marks: RevokeMark[] = [...allRevokes(s)];
  for (const o of ops) if (o.entity === 'deviceRevoke' && o.kind === 'create' && o.fields) marks.push(o.fields as unknown as RevokeMark);
  return revokedOpFilter(marks);
}

/** 移除時已收到某台裝置到第幾號（之後的紀錄忽略） */
export function seenUpTo(ops: Op[], base: Record<string, number> | null | undefined, deviceIds: string[]): Record<string, number> {
  const v = localVector(ops, base ?? {});
  return Object.fromEntries(deviceIds.map((d) => [d, v[d] ?? 0]));
}

/** 這台發起的換金鑰完成：切換到新金鑰與新同步設定 */
export function finishRotation(sec: HouseholdSecret): HouseholdSecret {
  const p = sec.pendingRotation;
  if (!p) return sec;
  const { pendingRotation: _p, ...rest } = sec;
  return { ...rest, key: p.key, epoch: p.epoch, keys: { ...sec.keys, [p.epoch]: p.key }, rotations: { ...(sec.rotations ?? {}), [p.epoch]: p.rotation }, sync: p.sync ?? sec.sync };
}

/** 換金鑰被別台搶先（中繼回 409／403）：放棄這次，等收到對方的新金鑰 */
export function abandonRotation(sec: HouseholdSecret): HouseholdSecret {
  const { pendingRotation: _p, ...rest } = sec;
  return rest;
}

/** 收下別台寄來的新金鑰 */
export function applyReceived(sec: HouseholdSecret, got: ReceivedKeys): HouseholdSecret {
  const r = got.ring;
  // 這台還沒完成的換金鑰若被同版本或更新的別人那次取代，就放棄（避免之後又切回自己的）
  const pending = sec.pendingRotation && r.epoch >= sec.pendingRotation.epoch ? undefined : sec.pendingRotation;
  const { pendingRotation: _p, ...rest } = sec;
  return {
    ...rest,
    key: r.keys[r.epoch],
    epoch: r.epoch,
    keys: r.keys,
    rotations: r.rotations,
    ...(r.alt?.length ? { alt: r.alt } : {}),
    sync: got.sync !== undefined ? got.sync ?? sec.sync : sec.sync,
    ...(pending ? { pendingRotation: pending } : {}),
  };
}

/** 收件裝置清單（給使用者核對）：成員稱呼・裝置名稱 */
export function recipientLabels(s: SyncState, recipients: Array<{ member: string; deviceId: string }>): string[] {
  const proofs = new Map(liveRows<{ deviceId: string; name?: string }>(s, 'personalKeyProof').map((p) => [p.deviceId, p.name]));
  return recipients.map((r) => {
    const name = getRow<{ displayName: string }>(s, 'member', r.member)?.displayName ?? '成員';
    return `${name}・${proofs.get(r.deviceId) ?? '裝置'} ${r.deviceId.slice(0, 4).toUpperCase()}`;
  });
}
