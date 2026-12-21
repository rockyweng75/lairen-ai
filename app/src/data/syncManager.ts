import { relaySupportsProof } from './relayAuth';
import { gdriveTransport, localVector, relayTransport, relayWsUrl, syncOnce, syncDiagMessage, type Materialized, type Op, type RelaySigner, type SyncConfig, type SyncResult, type Transport, type PairingToken, type PersonalKeyRing } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { getDriveToken } from './gdriveAuth';
import { persist } from './persist';
import { diag } from './diagLog';

/** 每個家庭在這台裝置上的祕密：金鑰與同步方式（不進變更紀錄） */
export interface HouseholdSecret {
  /** 目前的家庭金鑰與版本 */
  key: string;
  epoch: number;
  /** 所有版本的金鑰（解開換金鑰前的舊批次） */
  keys: Record<number, string>;
  sync: SyncConfig | null;
  /** 轉交來的個人帳金鑰（同一成員的其他裝置封裝給這台；只存在裝置）；有版本時＝目前版本 */
  personalKey?: string;
  /** 各版本的個人帳金鑰（移除裝置時輪換，#45；舊帳目用舊版解開） */
  personalKeys?: Record<number, string>;
  personalVersion?: number;
  /** 「加入我的另一台裝置」待用的配對碼（只存在裝置） */
  pairing?: PairingToken[];
  /** 各版本採用的輪換 id（#52；兩台同時換金鑰時判斷勝者） */
  rotations?: Record<number, string>;
  /** 同時換金鑰時輸的那把：只用來解密 */
  alt?: string[];
  /**
   * 這台發起、還沒完成的換金鑰（#52）：紀錄要先用舊金鑰送出、中繼換權杖後才切換。
   * 離線時保留，下次同步成功自動完成。只存在裝置。
   */
  pendingRotation?: { epoch: number; rotation: string; key: string; sync: SyncConfig | null };
}

/**
 * 這台裝置的個人帳金鑰環：有版本用版本；否則版本 1＝轉交來的金鑰，或這台自己的金鑰
 */
export function personalRing(sec: HouseholdSecret | null, own: string | null | undefined): PersonalKeyRing {
  if (sec?.personalKeys && sec.personalVersion) return { version: sec.personalVersion, keys: sec.personalKeys };
  const k = sec?.personalKey ?? own;
  return k ? { version: 1, keys: { 1: k } } : { version: 0, keys: {} };
}

/** 存回金鑰環：personalKey 保持＝目前版本（舊程式相容） */
export const withRing = (sec: HouseholdSecret, ring: PersonalKeyRing): HouseholdSecret => ({ ...sec, personalKey: ring.keys[ring.version], personalKeys: ring.keys, personalVersion: ring.version });

/** 解密時嘗試的金鑰：新版到舊版，最後是這台自己的金鑰（收到轉交前記的個人帳） */
export function personalKeysToTry(sec: HouseholdSecret | null, own: string | null | undefined): string[] {
  const ring = personalRing(sec, own);
  const out = Object.keys(ring.keys).map(Number).sort((a, b) => b - a).map((v) => ring.keys[v]);
  if (sec?.personalKey && !out.includes(sec.personalKey)) out.push(sec.personalKey);
  if (own && !out.includes(own)) out.push(own);
  return out;
}

/** 舊格式（沒有版本）補齊 */
export function normalizeSecret(s: (Partial<HouseholdSecret> & { key: string; sync: SyncConfig | null }) | null): HouseholdSecret | null {
  if (!s) return null;
  const epoch = s.epoch ?? 1;
  return { key: s.key, epoch, keys: { ...(s.keys ?? {}), [epoch]: s.key }, sync: s.sync, ...(s.personalKey ? { personalKey: s.personalKey } : {}), ...(s.personalKeys ? { personalKeys: s.personalKeys, personalVersion: s.personalVersion ?? Math.max(...Object.keys(s.personalKeys).map(Number)) } : {}), ...(s.pairing?.length ? { pairing: s.pairing } : {}), ...(s.rotations ? { rotations: s.rotations } : {}), ...(s.alt?.length ? { alt: s.alt } : {}), ...(s.pendingRotation ? { pendingRotation: s.pendingRotation } : {}) };
}

export interface SnapshotStore {
  vector: Record<string, number>;
  data: Materialized;
}
export const snapshotKey = (hid: string) => `snapshot.${hid}`;

export const secretKey = (hid: string) => `household.${hid}`;
export const random = (n: number) => Crypto.getRandomBytes(n);

export function transportFor(hid: string, cfg: SyncConfig, sign?: RelaySigner | null): Transport | null {
  if (cfg.kind === 'relay') return relayTransport({ url: cfg.url, token: cfg.token, householdId: hid, sign });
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
  /** #59 自架中繼的裝置簽章（已登記才有） */
  sign?: RelaySigner | null;
  localOps: () => Promise<Op[]>;
  receive: (ops: Op[]) => Promise<number>;
  photoHashes: () => string[];
  /** 目前畫面資料（產生快照用） */
  materialized: () => Materialized;
  /** 載入快照：取代本機資料基底 */
  loadSnapshot: (snap: SnapshotStore) => Promise<void>;
}): Promise<SyncResult> {
  const cfg = opts.secret.sync;
  const transport = cfg ? transportFor(opts.hid, cfg, opts.sign) : null;
  if (!transport || !cfg) return { pulled: 0, pushed: 0, photosUp: 0, photosDown: 0 };
  // #86 診斷日誌：只記管道、筆數、耗時、HTTP 狀態與主機（不記網址路徑、權杖、內容）
  const t0 = Date.now();
  const url = cfg.kind === 'relay' ? cfg.url : undefined;
  diag('sync', 'info', syncDiagMessage({ phase: 'start', kind: cfg.kind }));
  try {
    const r = await syncCore(opts, transport);
    diag('sync', 'info', syncDiagMessage({ phase: 'done', kind: cfg.kind, pulled: r.pulled, pushed: r.pushed, photos: r.photosUp + r.photosDown, ms: Date.now() - t0 }));
    return r;
  } catch (e) {
    const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : undefined;
    diag('sync', 'warn', syncDiagMessage({ phase: 'fail', kind: cfg.kind, url, status, ms: Date.now() - t0 }));
    throw e;
  }
}

function syncCore(opts: Parameters<typeof runSync>[0], transport: Transport): Promise<SyncResult> {
  return syncOnce({
    transport, key: opts.secret.key, epoch: opts.secret.epoch, keys: opts.secret.keys, altKeys: opts.secret.alt, device: opts.device, random,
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
export function subscribe(hid: string, cfg: SyncConfig, onChanged: () => void, onLive: (live: boolean) => void, sign?: () => RelaySigner | null): () => void {
  if (cfg.kind !== 'relay' || typeof WebSocket === 'undefined') return () => {};
  let ws: WebSocket | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const connect = async () => {
    if (closed) return;
    // #59 每次連線重新簽（nonce 只能用一次）
    const signer = sign?.() ?? null;
    // issue 253 新版中繼：簽章設定還沒準備好（第一次同步前）時先等，不用權杖本身連線
    if (!signer && (await relaySupportsProof(cfg.url))) {
      if (!closed) retry = setTimeout(() => void connect(), 2000);
      return;
    }
    const u = await relayWsUrl({ url: cfg.url, token: cfg.token, householdId: hid, sign: signer }).catch(() => null);
    if (closed) return;
    if (!u) { retry = setTimeout(() => void connect(), 5000); return; }
    ws = new WebSocket(u);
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
      if (!closed) retry = setTimeout(() => void connect(), 5000);
    };
    ws.onerror = () => ws?.close();
  };
  void connect();
  return () => {
    closed = true;
    if (retry) clearTimeout(retry);
    ws?.close();
  };
}
