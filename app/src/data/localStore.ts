import { emptyMaterialized, HlcClock, materialize, todayTaipei, type DeviceKeyPair, type Materialized, type Op } from '@home/shared';
import * as Crypto from 'expo-crypto';
import type { Mutation } from './mutations';
import { opStore } from './opstore';
import { persist } from './persist';
import { loadProfile, saveProfile } from './profileStore';
import type { SyncState } from './sync';
import { snapshotKey, type SnapshotStore } from './syncManager';
import { widgetData, type WidgetData } from './widgets';
import { readModuleLock } from './secrets';

/**
 * 不經過畫面（React）讀寫本機資料：桌面小工具的背景工作用。
 * App 開著時改用 SessionProvider 登記的即時工作階段，避免兩邊各自編流水號。
 */

/** 這台裝置的身分（不需要帳號） */
export interface Profile {
  deviceId: string;
  memberId: string;
  /** 目前家庭 id */
  householdId: string | null;
  /** 這台裝置的流水號 */
  seq: number;
  /** 裝置金鑰（私鑰只在這台裝置的加密區，#56；存檔時與 profile 分開） */
  keys?: DeviceKeyPair;
  /** 個人帳金鑰：個人帳目以此加密，其他家人解不開（同一成員其他裝置轉交來的存在 household secret） */
  personalKey?: string;
}

export const PROFILE_KEY = 'profile';

export interface LiveSession {
  sync: () => SyncState;
  memberId: () => string | null;
  commit: (m: Mutation) => void;
}

let live: LiveSession | null = null;

/** SessionProvider 掛載時登記；卸載時傳 null */
export function setLiveSession(s: LiveSession | null) {
  live = s;
}

export function getLiveSession(): LiveSession | null {
  return live;
}

/** 由快照＋本機紀錄算出目前資料 */
export async function loadLocal(): Promise<{ profile: Profile | null; mat: Materialized }> {
  const profile = await loadProfile();
  if (!profile?.householdId) return { profile, mat: emptyMaterialized() };
  const snap = await persist.read<SnapshotStore>(snapshotKey(profile.householdId));
  const ops = await opStore.load(profile.householdId);
  const mat = materialize(ops, snap ? (JSON.parse(JSON.stringify(snap.data)) as Materialized) : emptyMaterialized());
  return { profile, mat };
}

/**
 * 寫入一筆變更：App 開著時交給工作階段；否則直接附加到本機紀錄並更新流水號
 * （下次開 App 或同步時一起送出）。build 回傳字串表示驗證失敗。
 */
export async function commitLocal(build: (s: SyncState, memberId: string | null) => Mutation | string): Promise<Mutation | string> {
  const l = live;
  if (l) {
    const m = build(l.sync(), l.memberId());
    if (typeof m !== 'string') l.commit(m);
    return m;
  }
  const { profile, mat } = await loadLocal();
  if (!profile?.householdId) return '還沒有建立家庭';
  const m = build({ entities: mat.entities }, profile.memberId);
  if (typeof m === 'string' || !m.ops.length) return m;
  const clock = new HlcClock(profile.deviceId, mat.maxHlc || undefined);
  let seq = profile.seq;
  const ops: Op[] = m.ops.map((d) => ({ ...d, id: Crypto.randomUUID(), device: profile.deviceId, seq: ++seq, hlc: clock.tick(), author: profile.memberId }));
  await opStore.append(profile.householdId, ops);
  await saveProfile({ ...profile, seq });
  return m;
}

/** 小工具資料：App 開著用即時資料，否則讀本機快照 */
export async function currentWidgetData(today = todayTaipei()): Promise<WidgetData> {
  const l = live;
  // #94：倉管上鎖時桌面不顯示內容
  const lockedModules = (await readModuleLock().catch(() => null))?.modules ?? [];
  if (l) return widgetData(l.sync(), { meId: l.memberId(), today, lockedModules });
  const { profile, mat } = await loadLocal();
  return widgetData({ entities: mat.entities }, { meId: profile?.householdId ? profile.memberId : null, today, lockedModules });
}
