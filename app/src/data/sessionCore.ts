// 工作階段（SessionProvider）各部分共用的核心：本機資料、寫入、裝置上的祕密。
// session.tsx 建立一份（識別固定不變），交給 useSessionSync、useKeyRotation 等 hook 使用。
import { emptyMaterialized, materialize, type DeviceKeyPair, type HlcClock, type Materialized, type Op, type RelaySigner } from '@home/shared';
import type { MutableRefObject } from 'react';
import { opFilter } from './householdRotation';
import type { Profile } from './localStore';
import type { Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import type { Status } from './sessionTypes';
import type { SyncState } from './sync';
import { snapshotKey, type HouseholdSecret, type SnapshotStore } from './syncManager';

export interface SessionCore {
  /** 本機資料（就地更新） */
  mat: MutableRefObject<Materialized>;
  clock: MutableRefObject<HlcClock | null>;
  profileRef: MutableRefObject<Profile | null>;
  secretRef: MutableRefObject<HouseholdSecret | null>;
  /** 本機寫入的佇列：await 它＝前面的紀錄都已存好 */
  writeChain: MutableRefObject<Promise<void>>;
  /** #59 目前同步用的裝置簽章（已在中繼登記才有） */
  relaySignRef: MutableRefObject<RelaySigner | null>;
  /** 目前資料（mat 可能整個換掉，每次用都重新取） */
  state: () => SyncState;
  /** 寫入：產生變更紀錄、套用、保存、排程同步 */
  commit: (m: Mutation, householdId?: string) => void;
  saveProfile: (p: Profile) => Promise<void>;
  saveSecret: (hid: string, s: HouseholdSecret | null) => Promise<void>;
  setStatus: (s: Status) => void;
}

/** 會觸發重算的畫面狀態（version：本機資料每次變動加一） */
export interface SessionView {
  status: Status;
  version: number;
  profile: Profile | null;
  secret: HouseholdSecret | null;
}

/** 快照（若有）當作資料基底；複製一份，之後就地套用紀錄不會改到快照 */
export const snapshotBase = (snap: SnapshotStore | null): Materialized => (snap ? (JSON.parse(JSON.stringify(snap.data)) as Materialized) : emptyMaterialized());

/** 快照＋本機紀錄算出資料（App 內與桌面小工具共用）；被移除裝置在移除之後的紀錄不套用（#52） */
export function materializeLocal(snap: SnapshotStore | null, ops: Op[]): Materialized {
  const base = snapshotBase(snap);
  return materialize(ops.filter(opFilter({ entities: base.entities }, ops)), base);
}

/**
 * 用快照＋本機紀錄重算目前資料。
 * 讀完紀錄後同步換上 mat（不回傳給呼叫端再指定），避免中間寫入的紀錄被蓋掉。
 */
export async function reloadMaterialized(mat: MutableRefObject<Materialized>, hid: string): Promise<void> {
  const snap = await persist.read<SnapshotStore>(snapshotKey(hid));
  const ops = await opStore.load(hid);
  mat.current = materializeLocal(snap, ops);
}

/** 這台裝置的身分與 X25519 金鑰（封裝、解封裝用） */
export const deviceSelf = (p: Profile, keys: DeviceKeyPair) => ({ member: p.memberId, deviceId: p.deviceId, privateKey: keys.privateKey, publicKey: keys.publicKey });

/** 呼叫中繼用的連線設定 */
export const relayConfig = (sync: { url: string; token: string }, householdId: string) => ({ url: sync.url, token: sync.token, householdId });

/** mutations 與換金鑰計畫以字串表示驗證失敗：轉成例外 */
export function orThrow<T>(r: T | string): T {
  if (typeof r === 'string') throw new Error(r);
  return r;
}
