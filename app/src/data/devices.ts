import type { DeviceRevoke, PersonalKeyProof } from '@home/shared';
import { getRow, liveRows, type SyncState } from './sync';

export interface MyDevice {
  deviceId: string;
  name: string;
  /** 這台 */
  current: boolean;
  joinedAt: string | null;
  lastSyncAt: string | null;
}

/**
 * 本人已配對的裝置（成員資料上登記的、沒被移除的）：名稱、加入時間、最後同步（這台裝置送來的最後一筆變更）。
 * lastSeen 由工作階段從變更紀錄的 HLC 算出（裝置 id → ISO 時間）。
 */
export function myDevices(s: SyncState, memberId: string, myDeviceId: string | null, lastSeen: Record<string, string> = {}): MyDevice[] {
  const me = getRow<{ devices?: Record<string, string>; createdAt: string }>(s, 'member', memberId);
  if (!me) return [];
  const revoked = new Set(liveRows<DeviceRevoke & { id: string }>(s, 'deviceRevoke').map((r) => r.deviceId));
  const proofs = new Map(liveRows<PersonalKeyProof & { id: string }>(s, 'personalKeyProof').filter((p) => p.member === memberId).map((p) => [p.deviceId, p]));
  const claims = new Map(liveRows<{ deviceId: string; member: string; createdAt: string }>(s, 'deviceClaim').filter((c) => c.member === memberId).map((c) => [c.deviceId, c]));
  return Object.keys(me.devices ?? {})
    .filter((id) => !revoked.has(id))
    .map((id) => ({
      deviceId: id,
      name: `${proofs.get(id)?.name ?? '裝置'}・${id.slice(0, 4).toUpperCase()}`,
      current: id === myDeviceId,
      joinedAt: claims.get(id)?.createdAt ?? (id === myDeviceId || !claims.size ? me.createdAt : null),
      lastSyncAt: lastSeen[id] ?? null,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || (a.joinedAt ?? '').localeCompare(b.joinedAt ?? ''));
}

/** 這台裝置是否已被本人的其他裝置移除 */
export const isRevoked = (s: SyncState, deviceId: string | null) => !!deviceId && liveRows<DeviceRevoke & { id: string }>(s, 'deviceRevoke').some((r) => r.deviceId === deviceId);

/** 裝置顯示名稱（#59 同步簽章核准）：成員稱呼・裝置名稱・代號；不認得的裝置只顯示代號 */
export function deviceLabel(s: SyncState, deviceId: string): string {
  const owner = liveRows<{ id: string; displayName?: string; devices?: Record<string, string> }>(s, 'member').find((m) => m.devices?.[deviceId]);
  const proof = owner ? getRow<PersonalKeyProof>(s, 'personalKeyProof', `${owner.id}:${deviceId}`) : undefined;
  const code = deviceId.slice(0, 4).toUpperCase();
  return owner ? `${owner.displayName ?? '成員'}的${proof?.name ?? '裝置'}・${code}` : `未知的裝置・${code}`;
}
