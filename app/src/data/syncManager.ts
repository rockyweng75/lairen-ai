import { relayTransport, relayWsUrl, syncOnce, type Op, type SyncConfig, type SyncResult, type Transport } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { persist } from './persist';

/** 每個家庭在這台裝置上的祕密：金鑰與同步方式（不進變更紀錄） */
export interface HouseholdSecret {
  key: string;
  sync: SyncConfig | null;
}

export const secretKey = (hid: string) => `household.${hid}`;
export const random = (n: number) => Crypto.getRandomBytes(n);

export function transportFor(hid: string, cfg: SyncConfig): Transport | null {
  if (cfg.kind === 'relay') return relayTransport({ url: cfg.url, token: cfg.token, householdId: hid });
  return null; // 雲端硬碟、同網路直連：後續階段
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
}): Promise<SyncResult> {
  const transport = opts.secret.sync ? transportFor(opts.hid, opts.secret.sync) : null;
  if (!transport) return { pulled: 0, pushed: 0, photosUp: 0, photosDown: 0 };
  return syncOnce({
    transport, key: opts.secret.key, device: opts.device, random,
    localOps: opts.localOps, receive: opts.receive,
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
