import { canSeeThread, dmPeer, isDirect, threadList, unreadIn, type MessageLike, type MessagePushPrefs, type MessageReadLike } from '@home/shared';
import { persist } from './persist';
import { getRow, liveRows, type SyncState } from './sync';

/**
 * 家庭訊息（issue 104-A）：message（全家的文字在紀錄裡；私訊只有逐裝置封裝）、messageRead（id＝`<對話>:<成員>`）。
 * 走現有同步，外層是家庭金鑰加密的同步批次；私訊明文只在對話雙方的裝置記憶體。
 */
export interface MessageRow extends MessageLike { isDeleted: boolean; createdAt: string }

export const messageRows = (s: SyncState) => liveRows<MessageRow>(s, 'message').sort((a, b) => a.sentAt - b.sentAt || a.id.localeCompare(b.id));
export const messageReads = (s: SyncState): MessageReadLike[] => liveRows<MessageReadLike & { id: string }>(s, 'messageRead').map((r) => ({ thread: r.thread, member: r.member, readAt: r.readAt ?? 0 }));
export const threadMessages = (s: SyncState, thread: string) => messageRows(s).filter((m) => m.thread === thread);
/** 可以私訊的家人（未刪除的成員） */
export const memberList = (s: SyncState) => liveRows<{ id: string; displayName: string }>(s, 'member');
/** 名字對照：現在的家人；已移出的成員加註「（已移出）」，舊訊息仍看得出是誰 */
export function memberNames(s: SyncState): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of Object.values(s.entities.member ?? {}) as Array<{ id: string; displayName?: string; isDeleted?: boolean }>) {
    out.set(r.id, r.isDeleted ? `${r.displayName ?? '家人'}（已移出）` : r.displayName ?? '家人');
  }
  return out;
}
/** 私訊對象已被移出家庭（只能看過去的訊息，不能再傳） */
export const dmPeerGone = (s: SyncState, thread: string, me: string | null) => {
  if (!me || !isDirect(thread)) return false;
  const peer = dmPeer(thread, me);
  return !!peer && !getRow(s, 'member', peer);
};
export const threadsOf = (s: SyncState, me: string) => threadList(messageRows(s), messageReads(s), me, memberList(s).map((m) => m.id));
/** 我所有對話的未讀數 */
export function unreadTotal(s: SyncState, me: string): number {
  const rows = messageRows(s).filter((m) => canSeeThread(m.thread, me));
  const reads = messageReads(s);
  return [...new Set(rows.map((m) => m.thread))].reduce((n, t) => n + unreadIn(rows, reads, t, me), 0);
}

// ── 訊息推播開關（只存在這台裝置、不同步；沒設定＝開） ──
const PUSH_PREFS = 'message.prefs';
const pushListeners = new Set<() => void>();
export const loadMessagePushPrefs = async (): Promise<MessagePushPrefs> => (await persist.read<MessagePushPrefs>(PUSH_PREFS).catch(() => null)) ?? {};
export async function saveMessagePushPrefs(p: MessagePushPrefs): Promise<void> {
  await persist.write(PUSH_PREFS, p).catch(() => {});
  pushListeners.forEach((cb) => cb());
}
/** 開關改變時通知推播排程重排 */
export const onMessagePushPrefs = (cb: () => void) => { pushListeners.add(cb); return () => { pushListeners.delete(cb); }; };
