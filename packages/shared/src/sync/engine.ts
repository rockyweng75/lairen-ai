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
  /** 加密後的 Op[] */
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
}

export interface SyncContext {
  transport: Transport;
  key: string;
  device: string;
  /** 本機全部紀錄 */
  localOps(): Promise<Op[]>;
  /** 收到的紀錄（已解密），回傳新加入的筆數 */
  receive(ops: Op[]): Promise<number>;
  random?: RandomBytes;
  batchSize?: number;
  /** 照片：本機有、需要上傳的雜湊；以及本機缺少、需要下載的雜湊 */
  photos?: {
    referenced(): Promise<string[]>;
    readLocal(hash: string): Promise<Uint8Array | null>;
    writeLocal(hash: string, data: Uint8Array): Promise<void>;
  };
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  photosUp: number;
  photosDown: number;
}

/** 本機的版本向量：每台裝置連續收到的最大流水號 */
export function localVector(ops: Op[]): Record<string, number> {
  const seqs = new Map<string, Set<number>>();
  for (const o of ops) (seqs.get(o.device) ?? seqs.set(o.device, new Set()).get(o.device)!).add(o.seq);
  const v: Record<string, number> = {};
  for (const [d, set] of seqs) {
    let n = 0;
    while (set.has(n + 1)) n++;
    v[d] = n;
  }
  return v;
}

export async function syncOnce(ctx: SyncContext): Promise<SyncResult> {
  const random = ctx.random ?? defaultRandom;
  const size = ctx.batchSize ?? 200;
  const result: SyncResult = { pulled: 0, pushed: 0, photosUp: 0, photosDown: 0 };

  // 1. 拉取：只要我缺的
  let local = await ctx.localOps();
  const envelopes = await ctx.transport.pull(localVector(local));
  const incoming: Op[] = [];
  for (const e of envelopes) {
    try {
      incoming.push(...openJson<Op[]>(ctx.key, e.data));
    } catch {
      // 解不開：金鑰不同（可能是舊成員或資料損壞），略過
    }
  }
  if (incoming.length) {
    result.pulled = await ctx.receive(incoming);
    local = await ctx.localOps();
  }

  // 2. 推送：管道上缺的紀錄。也幫其他裝置轉送（例如只在同網路同步過的家人），批次內容與來源裝置一致
  const remote = await ctx.transport.vector();
  const lv = localVector(local);
  const out: Envelope[] = [];
  let pushed = 0;
  for (const [device, upTo] of Object.entries(lv)) {
    const from = remote[device] ?? 0;
    if (upTo <= from) continue;
    const list = local.filter((o) => o.device === device && o.seq > from && o.seq <= upTo).sort((a, b) => a.seq - b.seq);
    for (let i = 0; i < list.length; i += size) {
      const chunk = list.slice(i, i + size);
      out.push({ device, fromSeq: chunk[0].seq, toSeq: chunk[chunk.length - 1].seq, data: sealJson(ctx.key, chunk, random) });
    }
    pushed += list.length;
  }
  if (out.length) {
    await ctx.transport.push(out);
    result.pushed = pushed;
  }

  // 3. 照片：依雜湊補齊兩邊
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
