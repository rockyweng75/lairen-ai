import type { Op } from '../oplog';
import { openBytes, openJson, sealBytes, sealJson, type RandomBytes, defaultRandom } from './crypto';

/**
 * 同步引擎：三種管道共用。
 * - 傳送單位是「加密批次」：同一台裝置連續流水號的紀錄，fromSeq..toSeq
 * - 管道只負責存放與列出批次（依裝置與流水號），不理解內容
 */
export interface Envelope {
  device: string;
  fromSeq: number;
  toSeq: number;
  /** 加密所用的家庭金鑰版本（換金鑰後遞增；舊批次保留舊版本） */
  epoch?: number;
  /** 加密後的 Op[] */
  data: string;
}

/** 快照：某個版本向量為止的完整資料，讓新裝置不必下載全部歷史 */
export interface SnapshotEnvelope {
  vector: Record<string, number>;
  epoch: number;
  /** 加密後的 Materialized */
  data: string;
}

export interface Transport {
  /** 管道上各裝置已有的最大流水號 */
  vector(): Promise<Record<string, number>>;
  /** 取得對方有、我缺少的批次 */
  pull(mine: Record<string, number>): Promise<Envelope[]>;
  push(envelopes: Envelope[]): Promise<void>;
  hasPhoto(hash: string): Promise<boolean>;
  putPhoto(hash: string, sealed: Uint8Array): Promise<void>;
  getPhoto(hash: string): Promise<Uint8Array | null>;
  getSnapshot?(): Promise<SnapshotEnvelope | null>;
  putSnapshot?(s: SnapshotEnvelope): Promise<void>;
}

export interface SyncContext {
  transport: Transport;
  /** 目前使用的金鑰 */
  key: string;
  /** 目前金鑰版本（預設 1） */
  epoch?: number;
  /** 所有金鑰版本，用來解開舊批次（預設只有目前這把） */
  keys?: Record<number, string>;
  /** 同時輪換時輸的金鑰：只用來解密（#52） */
  altKeys?: string[];
  device: string;
  /** 本機全部紀錄 */
  localOps(): Promise<Op[]>;
  /** 收到的紀錄（已解密），回傳新加入的筆數 */
  receive(ops: Op[]): Promise<number>;
  random?: RandomBytes;
  batchSize?: number;
  /** 照片：本機有、需要上傳的雜湊；以及本機缺少、需要下載的雜湊 */
  /** 快照：base 為本機已涵蓋的版本向量；新裝置先載入快照 */
  snapshot?: {
    base(): Promise<Record<string, number> | null>;
    load(vector: Record<string, number>, data: unknown): Promise<void>;
    build(): Promise<{ vector: Record<string, number>; data: unknown } | null>;
    /** 距上次快照累積多少筆就產生新快照（預設 500） */
    every?: number;
  };
  photos?: {
    referenced(): Promise<string[]>;
    readLocal(hash: string): Promise<Uint8Array | null>;
    writeLocal(hash: string, data: Uint8Array): Promise<void>;
  };
}

export interface SyncResult {
  snapshotLoaded?: boolean;
  snapshotSaved?: boolean;
  pulled: number;
  pushed: number;
  photosUp: number;
  photosDown: number;
}

/** 本機的版本向量：每台裝置連續收到的最大流水號（快照涵蓋的部分視為已有） */
export function localVector(ops: Op[], base: Record<string, number> = {}): Record<string, number> {
  const seqs = new Map<string, Set<number>>();
  for (const o of ops) (seqs.get(o.device) ?? seqs.set(o.device, new Set()).get(o.device)!).add(o.seq);
  const v: Record<string, number> = { ...base };
  for (const [d, set] of seqs) {
    let n = base[d] ?? 0;
    while (set.has(n + 1)) n++;
    v[d] = n;
  }
  return v;
}

const total = (v: Record<string, number>) => Object.values(v).reduce((a, b) => a + b, 0);

export async function syncOnce(ctx: SyncContext): Promise<SyncResult> {
  const random = ctx.random ?? defaultRandom;
  const size = ctx.batchSize ?? 200;
  const epoch = ctx.epoch ?? 1;
  const keys: Record<number, string> = { ...(ctx.keys ?? {}), [epoch]: ctx.key };
  const result: SyncResult = { pulled: 0, pushed: 0, photosUp: 0, photosDown: 0 };
  const open = <T>(e: { epoch?: number; data: string }): T | null => {
    // 先用該版本的金鑰；兩台同時換金鑰時同一版本可能有另一把（altKeys）
    const tryKeys = [keys[e.epoch ?? 1], ...(ctx.altKeys ?? [])].filter((k): k is string => !!k);
    for (const k of tryKeys) {
      try {
        return openJson<T>(k, e.data);
      } catch {
        /* 換下一把；都不對＝被移除的成員或資料損壞 */
      }
    }
    return null;
  };

  // 0. 新裝置：先載入快照
  let local = await ctx.localOps();
  let base = (await ctx.snapshot?.base()) ?? {};
  if (ctx.snapshot && local.length === 0 && total(base) === 0 && ctx.transport.getSnapshot) {
    const snap = await ctx.transport.getSnapshot();
    const data = snap ? open<unknown>(snap) : null;
    if (snap && data) {
      await ctx.snapshot.load(snap.vector, data);
      base = snap.vector;
      result.snapshotLoaded = true;
    }
  }

  // 1. 拉取：只要我缺的
  const envelopes = await ctx.transport.pull(localVector(local, base));
  const incoming: Op[] = [];
  for (const e of envelopes) {
    const ops = open<Op[]>(e);
    if (ops) incoming.push(...ops.filter((o) => o.seq > (base[o.device] ?? 0)));
  }
  if (incoming.length) {
    result.pulled = await ctx.receive(incoming);
    local = await ctx.localOps();
  }

  // 2. 推送：管道上缺的紀錄。也幫其他裝置轉送（例如只在同網路同步過的家人），批次內容與來源裝置一致
  const remote = await ctx.transport.vector();
  const lv = localVector(local, base);
  const out: Envelope[] = [];
  let pushed = 0;
  for (const [device, upTo] of Object.entries(lv)) {
    const from = remote[device] ?? 0;
    if (upTo <= from) continue;
    const list = local.filter((o) => o.device === device && o.seq > from && o.seq <= upTo).sort((a, b) => a.seq - b.seq);
    if (!list.length || list[0].seq !== from + 1) continue; // 缺口（在快照裡）由原裝置負責
    for (let i = 0; i < list.length; i += size) {
      const chunk = list.slice(i, i + size);
      out.push({ device, fromSeq: chunk[0].seq, toSeq: chunk[chunk.length - 1].seq, epoch, data: sealJson(ctx.key, chunk, random) });
    }
    pushed += list.length;
  }
  if (out.length) {
    await ctx.transport.push(out);
    result.pushed = pushed;
  }

  // 3. 快照：累積夠多紀錄時，由任一裝置產生新快照
  if (ctx.snapshot && ctx.transport.getSnapshot && ctx.transport.putSnapshot) {
    const every = ctx.snapshot.every ?? 500;
    const remoteNow = result.pushed ? await ctx.transport.vector() : remote;
    const snap = await ctx.transport.getSnapshot();
    if (total(remoteNow) - total(snap?.vector ?? {}) >= every) {
      const built = await ctx.snapshot.build();
      if (built && total(built.vector) > total(snap?.vector ?? {})) {
        await ctx.transport.putSnapshot({ vector: built.vector, epoch, data: sealJson(ctx.key, built.data, random) });
        result.snapshotSaved = true;
      }
    }
  }

  // 4. 照片：依雜湊補齊兩邊
  if (ctx.photos) {
    for (const hash of await ctx.photos.referenced()) {
      const localData = await ctx.photos.readLocal(hash);
      if (localData) {
        if (!(await ctx.transport.hasPhoto(hash))) {
          await ctx.transport.putPhoto(hash, sealBytes(ctx.key, localData, random));
          result.photosUp++;
        }
      } else {
        const sealed = await ctx.transport.getPhoto(hash);
        if (sealed) {
          try {
            await ctx.photos.writeLocal(hash, openBytes(ctx.key, sealed));
            result.photosDown++;
          } catch {
            /* 解不開就略過 */
          }
        }
      }
    }
  }
  return result;
}
