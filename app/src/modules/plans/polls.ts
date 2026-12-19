import { pollState, tallyPoll, type PollLike, type PollStatus, type PollTally, type PollVoteLike } from '@home/shared';
import { getRow, liveRows, type SyncState } from '../../data/sync';
import { memberIds } from './meals';

/** 出席意願調查（#80 ②）：poll、pollVote（id＝調查:成員，每人一筆） */
export const polls = (s: SyncState): PollLike[] => liveRows<PollLike>(s, 'poll');
export const pollVotes = (s: SyncState, pollId?: string): PollVoteLike[] => liveRows<PollVoteLike>(s, 'pollVote').filter((v) => !pollId || v.pollId === pollId);
export const getPoll = (s: SyncState, id: string) => getRow<PollLike & { createdAt: string }>(s, 'poll', id);

export interface PollView { poll: PollLike & { createdAt?: string }; state: PollStatus; tally: PollTally }

export function pollView(s: SyncState, id: string, nowMs: number): PollView | null {
  const poll = getPoll(s, id);
  if (!poll) return null;
  return { poll, state: pollState(poll, nowMs), tally: tallyPoll(poll, pollVotes(s, id), memberIds(s)) };
}

/** 清單：進行中在前（依截止），其他依建立時間新到舊 */
export function pollViews(s: SyncState, nowMs: number): PollView[] {
  const ids = memberIds(s);
  const votes = pollVotes(s);
  return liveRows<PollLike & { createdAt: string }>(s, 'poll')
    .map((poll) => ({ poll, state: pollState(poll, nowMs), tally: tallyPoll(poll, votes.filter((v) => v.pollId === poll.id), ids) }))
    .sort((a, b) => (a.state === 'Open') !== (b.state === 'Open') ? (a.state === 'Open' ? -1 : 1) : a.state === 'Open' ? (a.poll.deadline < b.poll.deadline ? -1 : 1) : ((a.poll.createdAt ?? '') < (b.poll.createdAt ?? '') ? 1 : -1));
}

/** 發起人或管理者可以延長、結束、採用、刪除 */
export const canManagePoll = (p: Pick<PollLike, 'createdBy'>, me: { id: string; role: string } | null) => !!me && (p.createdBy === me.id || me.role === 'Admin');
