/**
 * 家庭訊息（issue 104-A）：走現有同步（雲端硬碟、NAS、中繼），不需要另外的伺服器。
 * - 全家：`thread`＝`family`，內容在紀錄裡（外層家庭金鑰加密的同步批次）
 * - 私訊：`thread`＝`dm:<成員 a>:<成員 b>`（id 排序），內容逐裝置封裝（sync/messageSeal），紀錄裡不留明文
 * - 已讀：`messageRead`（id＝`<對話>:<成員>`，只改自己的），記讀到的時間
 * - 收回：軟刪除（可復原）
 */
import type { MessageSeal } from './sync/messageSeal';

export const FAMILY_THREAD = 'family';
export const MESSAGE_MAX = 500;
export type MessageLinkKind = 'item' | 'plan';
export interface MessageLink { kind: MessageLinkKind; id: string; label: string }

export interface MessageLike {
  id: string;
  thread: string;
  from: string;
  fromDevice: string;
  /** 私訊：寄件裝置公鑰（解封與驗證用） */
  fromPub?: string | null;
  /** 全家訊息的文字；私訊為 null */
  text?: string | null;
  link?: MessageLink | null;
  /** 私訊：裝置 id → 封裝 */
  seals?: Record<string, MessageSeal> | null;
  sentAt: number;
}
export interface MessageReadLike { thread: string; member: string; readAt: number }

export const dmThread = (a: string, b: string) => `dm:${[a, b].sort().join(':')}`;
export const isDirect = (thread: string) => thread.startsWith('dm:');
/** 私訊的兩位成員；全家回傳 null */
export function dmMembers(thread: string): [string, string] | null {
  if (!isDirect(thread)) return null;
  const [, a, b] = thread.split(':');
  return a && b ? [a, b] : null;
}
/** 這位成員看得到這個對話（全家、或是私訊的一方） */
export const canSeeThread = (thread: string, member: string) => thread === FAMILY_THREAD || (dmMembers(thread)?.includes(member) ?? false);
/** 私訊的對方 */
export const dmPeer = (thread: string, me: string) => dmMembers(thread)?.find((m) => m !== me) ?? null;
export const messageReadId = (thread: string, member: string) => `${thread}:${member}`;

export function validateMessage(text: string, link: MessageLink | null): string | null {
  const t = text.trim();
  if (!t && !link) return '請輸入訊息';
  if (t.length > MESSAGE_MAX) return `訊息最多 ${MESSAGE_MAX} 字`;
  if (link && (!link.id || !link.label || (link.kind !== 'item' && link.kind !== 'plan'))) return '附上的連結不正確';
  return null;
}

/** 讀到的時間 */
export function readAtOf(reads: MessageReadLike[], thread: string, member: string): number {
  return reads.find((r) => r.thread === thread && r.member === member)?.readAt ?? 0;
}

/** 未讀：別人傳的、晚於我讀到的時間 */
export function unreadIn(messages: MessageLike[], reads: MessageReadLike[], thread: string, me: string): number {
  const at = readAtOf(reads, thread, me);
  return messages.filter((m) => m.thread === thread && m.from !== me && m.sentAt > at).length;
}

/** 已讀這則的成員（不含寄件人） */
export function seenBy(m: Pick<MessageLike, 'thread' | 'from' | 'sentAt'>, reads: MessageReadLike[], members: string[]): string[] {
  return members.filter((id) => id !== m.from && canSeeThread(m.thread, id) && readAtOf(reads, m.thread, id) >= m.sentAt);
}

export interface ThreadSummary { thread: string; last: MessageLike | null; unread: number }

/** 我的對話：全家固定第一個，其他私訊依最後訊息新到舊；peers＝可以私訊的家人（沒有對話也列出） */
export function threadList(messages: MessageLike[], reads: MessageReadLike[], me: string, peers: string[]): ThreadSummary[] {
  const by = new Map<string, MessageLike[]>();
  for (const m of messages) {
    if (!canSeeThread(m.thread, me)) continue;
    const list = by.get(m.thread) ?? [];
    list.push(m);
    by.set(m.thread, list);
  }
  const sum = (thread: string): ThreadSummary => {
    const list = by.get(thread) ?? [];
    const last = list.reduce<MessageLike | null>((a, b) => (!a || b.sentAt > a.sentAt ? b : a), null);
    return { thread, last, unread: unreadIn(list, reads, thread, me) };
  };
  const dms = new Set([...by.keys()].filter(isDirect));
  for (const p of peers) if (p !== me) dms.add(dmThread(me, p));
  return [sum(FAMILY_THREAD), ...[...dms].map(sum).sort((a, b) => (b.last?.sentAt ?? 0) - (a.last?.sentAt ?? 0) || a.thread.localeCompare(b.thread))];
}

/** 新訊息推播：別人傳的、還沒讀、最近 2 天內、還沒送過；私訊在鎖定畫面不顯示內容 */
export interface MessagePush { id: string; at: number; title: string; body: string; keys: string[]; url: string }
/** 這台裝置的訊息推播開關（只存在裝置、不同步）；沒設定＝開 */
export interface MessagePushPrefs { family?: boolean; direct?: boolean }

export function messagePushes(messages: MessageLike[], reads: MessageReadLike[], me: string, nowMs: number, delivered: ReadonlySet<string>, name: (id: string) => string, prefs: MessagePushPrefs = {}): MessagePush[] {
  const out: MessagePush[] = [];
  for (const m of messages) {
    if (m.from === me || !canSeeThread(m.thread, me) || m.sentAt <= readAtOf(reads, m.thread, me) || nowMs - m.sentAt > 2 * 86400000) continue;
    if ((isDirect(m.thread) ? prefs.direct : prefs.family) === false) continue;
    const key = `msg:${m.id}`;
    if (delivered.has(key)) continue;
    const who = name(m.from);
    const direct = isDirect(m.thread);
    const text = (m.text ?? '').trim() || (m.link ? `分享了「${m.link.label}」` : '');
    out.push({
      id: key, at: Math.max(nowMs, m.sentAt), keys: [key], url: `/messages?thread=${encodeURIComponent(m.thread)}`,
      title: direct ? `${who}傳了私訊` : `家庭訊息・${who}`, body: direct ? '打開 App 查看' : text.length > 60 ? `${text.slice(0, 60)}…` : text,
    });
  }
  return out;
}
