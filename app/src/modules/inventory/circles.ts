import {
  buildFeedItems, buildReplies, CIRCLE_INVITE_TTL_MS, circleDrivePublisher, circleRelayPublisher, decodeCircleInvite, decodeCircleReply, encodeCircleInvite, encodeCircleReply, fetchCircleFeed,
  generateCircleKeyPair, generateKey, incomingRequests, mergeMembers, outgoingStatus, openCircleRekey, openFeed, planCircleRekey, sealFeed, toBase64Url,
  type CircleChannel, type CircleEnvelope, type CircleFeed, type RelaySigner, type CircleKeyRing, type CircleMemberInfo, type CircleRekey, type CircleRequest, type ListingRow, type LoanAsk, type LoanDue, type LoanRow, type LoanSources, type SyncConfig,
} from '@home/shared';
import { persist } from '../../data/persist';
import { readSecret, writeSecret } from '../../data/secrets';
import { liveRows, type SyncState } from '../../data/sync';

/**
 * 親友圈（#95）App 端。
 * - 圈金鑰環、圈私鑰、自家唯讀權杖、各家唯讀權杖、我的申請：加密區 `circles`（#56；只在加入的那台裝置）
 * - 對方家庭的內容：本機圈快取 `circle.cache`（一般快取，標準等級加密；可清除）——**不寫入自家變更紀錄**
 * - 自家變更紀錄只有 circleListing（標記）與 circleLoan（物主端借出狀態），經 mutations 寫入
 */
export const CIRCLES_KEY = 'circles';
export const CIRCLE_CACHE_KEY = 'circle.cache';

export interface CircleState {
  id: string;
  name: string;
  /** 這個圈屬於哪個家庭（換家庭時不顯示） */
  householdId: string;
  myNick: string;
  ring: CircleKeyRing;
  keys: { privateKey: string; publicKey: string };
  /** 自家中繼的圈唯讀權杖（給其他家讀） */
  readToken: string | null;
  /** 自家雲端硬碟的發布檔案 id */
  driveFileId?: string | null;
  /** 其他家庭（不含自己） */
  members: CircleMemberInfo[];
  /** 已退出或被移出的家庭 */
  removed: string[];
  /** 封鎖（只在本機隱藏） */
  blocked: string[];
  /** 我發出、還沒用過的邀請 */
  pending: Array<{ nonce: string; exp: string }>;
  /** 我的申請（寫在自己的發布內容） */
  requests: CircleRequest[];
  /** 我發起的換圈金鑰（繼續發布，讓離線的家庭補收） */
  rekeys: CircleRekey[];
  version: number;
  createdBy: string;
  createdAt: string;
  joinedAt: string;
  /** 加入時產生的回覆碼（給邀請者掃描；對方收下前可以再出示） */
  replyCode?: string | null;
  /** 各家最後讀取錯誤（畫面提示） */
  errors?: Record<string, string>;
}
export interface CirclesSecret { circles: CircleState[] }
export type CircleCache = Record<string, Record<string, { feed: CircleFeed; at: string }>>;

type Random = (n: number) => Uint8Array;
const nowIso = () => new Date().toISOString();

// ── 存取 ──
let cache: CirclesSecret | null = null;
const listeners = new Set<() => void>();
export const onCirclesChange = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const emit = () => listeners.forEach((cb) => { try { cb(); } catch { /* 忽略 */ } });

export async function loadCircles(): Promise<CirclesSecret> {
  if (cache) return cache;
  cache = (await readSecret<CirclesSecret>(CIRCLES_KEY).catch(() => null)) ?? { circles: [] };
  return cache;
}
export async function saveCircles(v: CirclesSecret): Promise<void> {
  cache = v;
  await writeSecret(CIRCLES_KEY, v.circles.length ? v : null);
  emit();
}
export const resetCirclesCache = () => { cache = null; };
export async function loadCircleCache(): Promise<CircleCache> {
  return (await persist.read<CircleCache>(CIRCLE_CACHE_KEY).catch(() => null)) ?? {};
}
export async function saveCircleCache(c: CircleCache): Promise<void> {
  await persist.write(CIRCLE_CACHE_KEY, Object.keys(c).length ? c : null);
  emit();
}
/** 清除某個圈（或全部）的本機快取 */
export async function clearCircleCache(cid?: string): Promise<void> {
  const c = await loadCircleCache();
  if (cid) delete c[cid];
  await saveCircleCache(cid ? c : {});
}

// ── 管道 ──
export interface ChannelEnv {
  householdId: string;
  sync: SyncConfig | null;
  fetch?: typeof fetch;
  driveToken?: (force?: boolean) => Promise<string>;
  /** #59 中繼裝置簽章（已登記才有；家庭只接受簽章時親友圈發布也要簽） */
  sign?: () => RelaySigner | null;
  random: Random;
}

/** 這家給其他家的讀取方式（加入時交換） */
export function myChannel(st: Pick<CircleState, 'readToken' | 'driveFileId'>, env: Pick<ChannelEnv, 'householdId' | 'sync'>): CircleChannel | null {
  if (env.sync?.kind === 'relay' && st.readToken) return { kind: 'relay', url: env.sync.url, household: env.householdId, token: st.readToken };
  if (env.sync?.kind === 'gdrive' && st.driveFileId) return { kind: 'gdrive', fileId: st.driveFileId };
  return null;
}
export const myInfo = (st: CircleState, env: Pick<ChannelEnv, 'householdId' | 'sync'>): CircleMemberInfo => ({ household: env.householdId, nick: st.myNick, channel: myChannel(st, env), pub: st.keys.publicKey, joinedAt: st.joinedAt });
export const canPublish = (sync: SyncConfig | null) => sync?.kind === 'relay' || sync?.kind === 'gdrive';

/** 設定（或更換）自家的唯讀存取：中繼換唯讀權杖；雲端硬碟在第一次發布時建立 */
async function setupReader(st: CircleState, env: ChannelEnv, graceDays = 0): Promise<CircleState> {
  if (env.sync?.kind === 'relay') {
    const token = toBase64Url(env.random(24));
    await circleRelayPublisher({ url: env.sync.url, household: env.householdId, token: env.sync.token, sign: env.sign?.() ?? null }, env.fetch).setReader(st.id, token, graceDays);
    return { ...st, readToken: token };
  }
  if (env.sync?.kind === 'gdrive' && graceDays === 0 && st.driveFileId && env.driveToken) {
    // 雲端硬碟沒有寬限：刪檔，下次發布建立新檔案（新的唯讀連結）
    await circleDrivePublisher({ folderId: env.sync.folderId, getToken: env.driveToken }, env.fetch).remove(st.driveFileId).catch(() => null);
    return { ...st, driveFileId: null };
  }
  return st;
}

// ── 建立、邀請、加入 ──
export async function createCircle(input: { name: string; nick: string }, env: ChannelEnv): Promise<CircleState> {
  if (!input.name.trim()) throw new Error('請輸入親友圈名稱');
  if (!input.nick.trim()) throw new Error('請輸入你家的暱稱');
  const t = nowIso();
  let st: CircleState = {
    id: toBase64Url(env.random(12)).replace(/_/g, 'x'), name: input.name.trim(), householdId: env.householdId, myNick: input.nick.trim(),
    ring: { epoch: 1, keys: { 1: generateKey(env.random) } }, keys: generateCircleKeyPair(env.random), readToken: null, driveFileId: null,
    members: [], removed: [], blocked: [], pending: [], requests: [], rekeys: [], version: 0, createdBy: env.householdId, createdAt: t, joinedAt: t,
  };
  st = await setupReader(st, env);
  return st;
}

/** 出示邀請（15 分鐘、一次性）：圈金鑰、我與其他成員的管道 */
export function makeInvite(st: CircleState, env: Pick<ChannelEnv, 'householdId' | 'sync' | 'random'>, now = Date.now()): { st: CircleState; code: string; exp: string } {
  const nonce = toBase64Url(env.random(12));
  const exp = new Date(now + CIRCLE_INVITE_TTL_MS).toISOString();
  const pending = [...st.pending.filter((p) => Date.parse(p.exp) > now), { nonce, exp }];
  const code = encodeCircleInvite({ v: 1, type: 'circle', circle: st.id, name: st.name, key: st.ring.keys[st.ring.epoch], epoch: st.ring.epoch, from: myInfo(st, env), members: st.members.filter((m) => !st.removed.includes(m.household)), exp, nonce });
  return { st: { ...st, pending }, code, exp };
}

/** 掃描邀請加入：回傳新的圈與要給邀請者的回覆碼 */
export async function joinCircle(code: string, nick: string, env: ChannelEnv, existing: CircleState[]): Promise<{ st: CircleState; reply: string }> {
  const inv = decodeCircleInvite(code);
  if (typeof inv === 'string') throw new Error(inv);
  if (!nick.trim()) throw new Error('請輸入你家的暱稱');
  if (inv.from.household === env.householdId) throw new Error('這是你家自己的邀請');
  if (existing.some((c) => c.id === inv.circle && c.householdId === env.householdId)) throw new Error('已經在這個親友圈了');
  const t = nowIso();
  let st: CircleState = {
    id: inv.circle, name: inv.name, householdId: env.householdId, myNick: nick.trim(), ring: { epoch: inv.epoch, keys: { [inv.epoch]: inv.key } }, keys: generateCircleKeyPair(env.random),
    readToken: null, driveFileId: null, members: mergeMembers([inv.from], inv.members, [env.householdId]), removed: [], blocked: [], pending: [], requests: [], rekeys: [], version: 0,
    createdBy: inv.from.household, createdAt: t, joinedAt: t,
  };
  st = await setupReader(st, env);
  // 雲端硬碟要先發布一次才有檔案 id（唯讀連結）
  if (env.sync?.kind === 'gdrive' && env.driveToken) st = await publishCircle(st, { entities: {} }, env);
  const reply = encodeCircleReply(st.id, inv.nonce, inv.key, myInfo(st, env), env.random);
  return { st: { ...st, replyCode: reply }, reply };
}

/** 邀請者收下回覆碼：新成員加入，之後由我的發布內容轉發給其他家庭 */
export function acceptReply(st: CircleState, code: string, now = Date.now()): CircleState | string {
  const nonces = st.pending.filter((p) => Date.parse(p.exp) > now - 60 * 60 * 1000).map((p) => p.nonce);
  const r = decodeCircleReply(code, st.id, st.ring.keys[st.ring.epoch], nonces);
  if (typeof r === 'string') return r;
  if (r.member.household === st.householdId) return '這是你家自己的回覆碼';
  return { ...st, members: mergeMembers(st.members, [{ ...r.member, joinedAt: nowIso() }], []), removed: st.removed.filter((h) => h !== r.member.household), pending: st.pending.filter((p) => p.nonce !== r.nonce) };
}

// ── 發布 ──
/** 自家的發布內容：只有標記到這個圈的物品（名稱、狀態、備註）、我的申請、物主端回覆、轉發的成員名單 */
export function buildFeed(st: CircleState, s: SyncState, version: number, extra: Partial<CircleFeed> = {}): CircleFeed {
  const listings = liveRows<ListingRow>(s, 'circleListing');
  const items = liveRows<{ id: string; name: string }>(s, 'item');
  const loans = liveRows<LoanRow>(s, 'circleLoan');
  return {
    v: 1, circle: st.id, household: st.householdId, nick: st.myNick, version, epoch: st.ring.epoch,
    items: buildFeedItems(st.id, listings, items, loans), requests: st.requests, replies: buildReplies(st.id, loans),
    members: st.members.filter((m) => !st.removed.includes(m.household)), ...extra,
  };
}

export async function publishCircle(st: CircleState, s: SyncState, env: ChannelEnv, extra: Partial<CircleFeed> = {}): Promise<CircleState> {
  if (!canPublish(env.sync)) return st;
  const version = Math.max(Date.now(), st.version + 1);
  let next = { ...st, version };
  const feed = buildFeed(next, s, version, { channel: myChannel(next, env), ...extra });
  const envl: CircleEnvelope = sealFeed(next.ring, feed, next.rekeys.slice(-3), env.random);
  if (env.sync?.kind === 'relay') {
    await circleRelayPublisher({ url: env.sync.url, household: env.householdId, token: env.sync.token, sign: env.sign?.() ?? null }, env.fetch).publish(st.id, envl);
  } else if (env.sync?.kind === 'gdrive' && env.driveToken) {
    const id = await circleDrivePublisher({ folderId: env.sync.folderId, getToken: env.driveToken }, env.fetch).publish(st.id, envl, st.driveFileId);
    next = { ...next, driveFileId: id };
  }
  return next;
}

// ── 拉取 ──
/**
 * 讀取各家的發布內容：收下換圈金鑰、解開內容存本機快取、併入轉發的成員、處理退出與移出。
 * needRekey＝看到成員退出且我是建圈家庭（要換圈金鑰）。
 */
export async function pullCircle(st: CircleState, cacheIn: CircleCache, env: ChannelEnv): Promise<{ st: CircleState; cache: CircleCache; needRekey: string[]; rotateReader: boolean }> {
  let next: CircleState = { ...st, errors: {} };
  const c: CircleCache = { ...cacheIn, [st.id]: { ...(cacheIn[st.id] ?? {}) } };
  const needRekey: string[] = [];
  let rotateReader = false;
  const queue = next.members.filter((m) => !next.removed.includes(m.household) && m.channel);
  const seen = new Set<string>();
  while (queue.length) {
    const m = queue.shift()!;
    if (seen.has(m.household)) continue;
    seen.add(m.household);
    try {
      const envl = await fetchCircleFeed(st.id, m.channel!, env.fetch, env.driveToken ? () => env.driveToken!() : undefined);
      if (!envl) continue;
      // 換圈金鑰：寄件家庭是成員，給我的封裝解得開才收
      for (const rk of envl.rekey ?? []) {
        if (next.ring.keys[rk.epoch]) continue;
        const k = openCircleRekey({ circle: st.id, me: { household: env.householdId, privateKey: next.keys.privateKey }, rekey: rk, members: next.members });
        if (k) {
          next = { ...next, ring: { epoch: Math.max(next.ring.epoch, rk.epoch), keys: { ...next.ring.keys, [rk.epoch]: k } }, removed: [...new Set([...next.removed, ...rk.removed])] };
          // 留下的家庭換自己的唯讀權杖（舊的寬限 7 天，只看得到新金鑰加密的內容）
          rotateReader = true;
        }
      }
      const feed = openFeed(next.ring, envl, { circle: st.id, household: m.household });
      c[st.id][m.household] = { feed, at: nowIso() };
      if (feed.left) {
        next = { ...next, removed: [...new Set([...next.removed, m.household])] };
        if (next.createdBy === env.householdId) needRekey.push(m.household);
        continue;
      }
      // 對方換了唯讀權杖：更新讀取方式；轉發的新成員併入並接著讀
      const updated: CircleMemberInfo = { ...m, nick: feed.nick, ...(feed.channel !== undefined ? { channel: feed.channel } : {}) };
      const merged = mergeMembers(next.members.map((x) => (x.household === m.household ? updated : x)), feed.members, [env.householdId, ...next.removed]);
      for (const n of merged) if (!seen.has(n.household) && n.channel && !queue.some((q) => q.household === n.household)) queue.push(n);
      next = { ...next, members: merged };
      // 邀請者已經轉發我（收下了回覆碼）：不用再出示回覆碼
      if (next.replyCode && feed.members.some((x) => x.household === env.householdId)) next = { ...next, replyCode: null };
    } catch (e) {
      next = { ...next, errors: { ...(next.errors ?? {}), [m.household]: e instanceof Error ? e.message : '讀取失敗' } };
    }
  }
  // 被移出的家庭的快取一起清掉
  for (const h of next.removed) delete c[st.id][h];
  return { st: next, cache: c, needRekey, rotateReader };
}

/** 換圈金鑰（移出或退出的家庭解不開之後的內容）；同時換自家唯讀權杖 */
export async function rekeyCircle(st: CircleState, remove: string[], env: ChannelEnv): Promise<CircleState> {
  const plan = planCircleRekey({ circle: st.id, me: { household: env.householdId, ...st.keys }, epoch: st.ring.epoch, members: st.members.filter((m) => !st.removed.includes(m.household)), remove, random: env.random });
  let next: CircleState = { ...st, ring: { epoch: plan.rekey.epoch, keys: { ...st.ring.keys, [plan.rekey.epoch]: plan.key } }, removed: [...new Set([...st.removed, ...remove])], rekeys: [...st.rekeys, plan.rekey].slice(-3) };
  next = await setupReader(next, env, 7).catch(() => next);
  return next;
}

/** 退出：發布「已退出」後刪除發布內容、撤銷唯讀權杖，刪掉本機的圈與快取 */
export async function leaveCircle(st: CircleState, s: SyncState, env: ChannelEnv): Promise<void> {
  try {
    await publishCircle(st, s, env, { left: true, items: [], requests: [], replies: [] });
  } catch { /* 離線也照樣在本機退出 */ }
  if (env.sync?.kind === 'relay') {
    // 讓還沒讀到「已退出」的家庭有幾天可以讀到（之後換權杖即失效）
    await circleRelayPublisher({ url: env.sync.url, household: env.householdId, token: env.sync.token, sign: env.sign?.() ?? null }, env.fetch).setReader(st.id, toBase64Url(env.random(24)), 0).catch(() => null);
  }
}

// ── 畫面用 ──
/** 圈內可瀏覽的物品（不含自己家、封鎖、已退出的家庭） */
export function browseItems(st: CircleState, c: CircleCache): Array<{ household: string; nick: string; item: CircleFeed['items'][number] }> {
  const out: Array<{ household: string; nick: string; item: CircleFeed['items'][number] }> = [];
  for (const [h, v] of Object.entries(c[st.id] ?? {})) {
    if (h === st.householdId || st.blocked.includes(h) || st.removed.includes(h) || v.feed.left) continue;
    for (const item of v.feed.items) out.push({ household: h, nick: v.feed.nick, item });
  }
  return out;
}
export const feedsOf = (st: CircleState, c: CircleCache): CircleFeed[] => Object.entries(c[st.id] ?? {}).filter(([h]) => !st.blocked.includes(h) && !st.removed.includes(h)).map(([, v]) => v.feed);
export const circleMember = (st: CircleState, c: CircleCache, h: string) => c[st.id]?.[h]?.feed.nick ?? st.members.find((m) => m.household === h)?.nick ?? '親友';

// ── 整體同步（背景與畫面共用；同時只跑一次） ──
let running: Promise<void> | null = null;
let again = false;
/** 讀取各家內容、處理換圈金鑰與退出、發布自家內容；只處理目前家庭的圈 */
export function syncAllCircles(getState: () => SyncState, env: ChannelEnv): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      const all = await loadCircles();
      if (!all.circles.some((c) => c.householdId === env.householdId)) return;
      let cacheNow = await loadCircleCache();
      const out: CircleState[] = [];
      for (const c of all.circles) {
        if (c.householdId !== env.householdId) { out.push(c); continue; }
        let st = c;
        try {
          const r = await pullCircle(st, cacheNow, env);
          st = r.st;
          cacheNow = r.cache;
          if (r.needRekey.length) st = await rekeyCircle(st, r.needRekey, env);
          else if (r.rotateReader) st = await setupReader(st, env, 7).catch(() => st);
          st = await publishCircle(st, getState(), env);
        } catch (e) {
          st = { ...st, errors: { ...(st.errors ?? {}), _publish: e instanceof Error ? e.message : '發布失敗' } };
        }
        out.push(st);
      }
      // 期間畫面可能改了圈（新增、退出）：以最新的為準，只更新還在的
      const latest = await loadCircles();
      const merged = latest.circles.map((c) => {
        const mine = out.find((o) => o.id === c.id && o.householdId === c.householdId);
        if (!mine) return c;
        // 畫面同時新增的申請、封鎖、邀請保留
        return { ...mine, requests: mergeById(mine.requests, c.requests), blocked: c.blocked, pending: c.pending, myNick: c.myNick };
      });
      await saveCircles({ circles: merged });
      await saveCircleCache(cacheNow);
    } while (again);
  })().finally(() => { running = null; });
  return running;
}
function mergeById<T extends { id: string }>(a: T[], b: T[]): T[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) m.set(x.id, x);
  return [...m.values()];
}

/** 更新一個圈（畫面動作）：讀最新、改、存 */
export async function updateCircle(cid: string, householdId: string, fn: (st: CircleState) => CircleState | Promise<CircleState>): Promise<CircleState> {
  const all = await loadCircles();
  const st = all.circles.find((c) => c.id === cid && c.householdId === householdId);
  if (!st) throw new Error('找不到這個親友圈');
  const next = await fn(st);
  await saveCircles({ circles: all.circles.map((c) => (c === st ? next : c)) });
  return next;
}
export async function removeCircleLocal(cid: string, householdId: string): Promise<void> {
  const all = await loadCircles();
  await saveCircles({ circles: all.circles.filter((c) => !(c.id === cid && c.householdId === householdId)) });
  await clearCircleCache(cid);
}

// ── 借用提醒與今天頁（issue 112） ──

/**
 * 借用提醒的來源：
 * - 借出：自家紀錄 circleLoan 狀態「借出中」（物主端，全家都看得到）
 * - 借入：這台的申請（加密區）＋物主回覆「借出中」，歸還日以物主回覆為準
 * - 申請：別家發布的申請、物主還沒回覆（等於待處理）
 * 只看目前家庭的圈；封鎖、移出的家庭不列。
 */
export function loanSources(s: SyncState, circles: CircleState[], c: CircleCache): LoanSources {
  const items = new Map(liveRows<{ id: string; name: string }>(s, 'item').map((i) => [i.id, i.name]));
  // 借出中的物品被刪除：東西還在對方那裡，照樣提醒，名稱從刪除前的紀錄取
  const anyName = (id: string) => items.get(id) ?? (s.entities.item?.[id] as { name?: string } | undefined)?.name ?? '物品';
  const loans = liveRows<LoanRow>(s, 'circleLoan');
  const nickOf = (cid: string, h: string) => c[cid]?.[h]?.feed.nick ?? circles.find((x) => x.id === cid)?.members.find((m) => m.household === h)?.nick ?? '親友';
  const lent: LoanDue[] = loans.filter((l) => l.status === 'lent').map((l) => ({ id: l.id, circle: l.circle, itemId: l.itemId, itemName: anyName(l.itemId), nick: l.borrowerNick || nickOf(l.circle, l.borrower), dueDate: l.dueDate ?? null }));
  const borrowed: LoanDue[] = [];
  const requests: LoanAsk[] = [];
  for (const st of circles) {
    const feeds = feedsOf(st, c);
    for (const r of st.requests) {
      const owner = c[st.id]?.[r.to]?.feed;
      if (!owner || st.blocked.includes(r.to) || st.removed.includes(r.to)) continue;
      if (outgoingStatus(r, owner) !== 'lent') continue;
      const reply = owner.replies.find((x) => x.request === r.id);
      borrowed.push({ id: r.id, circle: st.id, itemName: owner.items.find((x) => x.id === r.item)?.name ?? '物品', nick: owner.nick, dueDate: reply?.dueDate ?? r.dueDate ?? null });
    }
    for (const r of incomingRequests(st.householdId, feeds, loans.filter((l) => l.circle === st.id), st.id)) {
      if (r.status !== 'requested' || !items.has(r.item)) continue;
      requests.push({ id: r.id, circle: st.id, itemId: r.item, itemName: items.get(r.item)!, nick: r.nick, dueDate: r.dueDate ?? null, ...(r.message ? { message: r.message } : {}), at: r.at });
    }
  }
  return { lent, borrowed, requests };
}
