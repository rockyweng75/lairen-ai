import { gdriveTransport, localVector, relayTransport, relayWsUrl, syncOnce, type Materialized, type Op, type SyncConfig, type SyncResult, type Transport, type PairingToken } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { getDriveToken } from './gdriveAuth';
import { persist } from './persist';

/** 每個家庭在這台裝置上的祕密：金鑰與同步方式（不進變更紀錄） */
export interface HouseholdSecret {
  /** 目前的家庭金鑰與版本 */
  key: string;
  epoch: number;
  /** 所有版本的金鑰（解開換金鑰前的舊批次） */
  keys: Record<number, string>;
  sync: SyncConfig | null;
  /** 轉交來的個人帳金鑰（同一成員的其他裝置封裝給這台；只存在裝置） */
  personalKey?: string;
  /** 「加入我的另一台裝置」待用的配對碼（只存在裝置） */
  pairing?: PairingToken[];
}

/** 舊格式（沒有版本）補齊 */
export function normalizeSecret(s: (Partial<HouseholdSecret> & { key: string; sync: SyncConfig | null }) | null): HouseholdSecret | null {
  if (!s) return null;
  const epoch = s.epoch ?? 1;
  return { key: s.key, epoch, keys: { ...(s.keys ?? {}), [epoch]: s.key }, sync: s.sync, ...(s.personalKey ? { personalKey: s.personalKey } : {}), ...(s.pairing?.length ? { pairing: s.pairing } : {}) };
}

export interface SnapshotStore {
  vector: Record<string, number>;
  data: Materialized;
}
export const snapshotKey = (hid: string) => `snapshot.${hid}`;

export const secretKey = (hid: string) => `household.${hid}`;
export const random = (n: number) => Crypto.getRandomBytes(n);

export function transportFor(hid: string, cfg: SyncConfig): Transport | null {
  if (cfg.kind === 'relay') return relayTransport({ url: cfg.url, token: cfg.token, householdId: hid });
  if (cfg.kind === 'gdrive') return gdriveTransport({ folderId: cfg.folderId, householdId: hid, getToken: getDriveToken });
  return null; // 同網路直連：後續階段
}

export interface SyncStatusInfo {
  state: 'off' | 'idle' | 'syncing' | 'offline' | 'error';
  lastSyncAt: string | null;
  message: string | null;
  live: boolean;
}

/** 照片在本機以 data URL 字串存放；同步時以 UTF-8 位元組加密傳送 */
const enc = new TextEncoder();
const dec = new TextDecoder();

export async function runSync(opts: {
  hid: string;
  secret: HouseholdSecret;
  device: string;
  localOps: () => Promise<Op[]>;
  receive: (ops: Op[]) => Promise<number>;
  photoHashes: () => string[];
  /** 目前畫面資料（產生快照用） */
  materialized: () => Materialized;
  /** 載入快照：取代本機資料基底 */
  loadSnapshot: (snap: SnapshotStore) => Promise<void>;
}): Promise<SyncResult> {
  const transport = opts.secret.sync ? transportFor(opts.hid, opts.secret.sync) : null;
  if (!transport) return { pulled: 0, pushed: 0, photosUp: 0, photosDown: 0 };
  return syncOnce({
    transport, key: opts.secret.key, epoch: opts.secret.epoch, keys: opts.secret.keys, device: opts.device, random,
    localOps: opts.localOps, receive: opts.receive,
    snapshot: {
      base: async () => (await persist.read<SnapshotStore>(snapshotKey(opts.hid)))?.vector ?? null,
      load: async (vector, data) => {
        const snap = { vector, data: data as Materialized };
        await persist.write(snapshotKey(opts.hid), snap);
        await opts.loadSnapshot(snap);
      },
      build: async () => {
        const base = (await persist.read<SnapshotStore>(snapshotKey(opts.hid)))?.vector ?? {};
        return { vector: localVector(await opts.localOps(), base), data: opts.materialized() };
      },
    },
    photos: {
      referenced: async () => opts.photoHashes(),
      readLocal: async (h) => {
        const v = await persist.read<string>(`photo.${h}`);
        return v ? enc.encode(v) : null;
      },
      writeLocal: async (h, data) => persist.write(`photo.${h}`, dec.decode(data)),
    },
  });
}

/** 即時通知：中繼寫入後推送 changed；斷線自動重連 */
export function subscribe(hid: string, cfg: SyncConfig, onChanged: () => void, onLive: (live: boolean) => void): () => void {
  if (cfg.kind !== 'relay' || typeof WebSocket === 'undefined') return () => {};
  let ws: WebSocket | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const connect = () => {
    if (closed) return;
    ws = new WebSocket(relayWsUrl({ url: cfg.url, token: cfg.token, householdId: hid }));
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as { type: string };
        if (m.type === 'ready') onLive(true);
        if (m.type === 'changed') onChanged();
      } catch {
        /* 忽略 */
      }
    };
    ws.onclose = () => {
      onLive(false);
      if (!closed) retry = setTimeout(connect, 5000);
    };
    ws.onerror = () => ws?.close();
  };
  connect();
  return () => {
    closed = true;
    if (retry) clearTimeout(retry);
    ws?.close();
  };
}
