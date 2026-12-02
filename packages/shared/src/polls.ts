/**
 * 出席意願調查（#80 ②，data-model §6）：發起人列出選項（日期時段或自由文字），每人一筆回覆。
 * - 結果全家可見；不提供匿名（同步紀錄有作者）
 * - 截止後不能改回覆；發起人（或管理者）可延長截止、提前結束、採用
 * - 採用：選一個選項 → 建立 PlanEvent（行程，Assignees＝參加者）並通知參加者，同一個 Mutation
 * - 提醒未回覆：每天最多一次
 */
import type { NotifyCandidate } from './notifications';
import type { PlanEventLike } from './plans';
import { weekdayOf } from './period';

export type PollStatus = 'Open' | 'Closed' | 'Adopted';
export type PollAnswer = 'Yes' | 'No' | 'Maybe';
export const POLL_ANSWER_LABEL: Record<PollAnswer, string> = { Yes: '參加', No: '不參加', Maybe: '待定' };
export const POLL_STATUS_LABEL: Record<PollStatus, string> = { Open: '進行中', Closed: '已結束', Adopted: '已採用' };
export const POLL_MAX_GUESTS = 20;
export const POLL_MAX_OPTIONS = 10;

export interface PollOption {
  id: string;
  label: string;
  /** 日期時段選項（採用時帶入行程）；自由文字選項沒有 */
  date?: string | null;
  time?: string | null;
}

export interface PollLike {
  id: string;
  title: string;
  options: PollOption[];
  multi: boolean;
  allowMaybe: boolean;
  allowGuests: boolean;
  /** 截止（台北）YYYY-MM-DDTHH:MM */
  deadline: string;
  createdBy: string | null;
  status: PollStatus;
  adoptedOption?: string | null;
  planEventId?: string | null;
  note?: string | null;
  /** 提醒未回覆：最後一次的日期（每天最多一次）與時間（毫秒） */
  nudgedOn?: string | null;
  nudgedAt?: number | null;
  /** 採用時間（毫秒）：通知參加者 */
  adoptedAt?: number | null;
  /** 採用後行程的日期 */
  adoptedDate?: string | null;
}

export interface PollVoteLike {
  pollId: string;
  memberId: string;
  answer: PollAnswer;
  /** 參加或待定的選項 id（不參加時為空） */
  choices: string[];
  guests: number;
  note?: string | null;
}

export const pollVoteId = (pollId: string, memberId: string) => `${pollId}:${memberId}`;
const DT = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 截止時刻（毫秒） */
export const pollDeadlineAt = (deadline: string) => Date.parse(`${deadline}:00+08:00`);

/** 日期時段選項的文字：「1/30（六）晚上 18:00」 */
export function optionLabel(o: Pick<PollOption, 'label' | 'date' | 'time'>): string {
  if (!o.date) return o.label;
  const d = `${Number(o.date.slice(5, 7))}/${Number(o.date.slice(8, 10))}（${'日一二三四五六'[weekdayOf(o.date)]}）`;
  return [d, o.label, o.time].filter(Boolean).join(' ');
}

export function validatePoll(p: Pick<PollLike, 'title' | 'options' | 'deadline'>, nowMs: number): string | null {
  if (!p.title.trim()) return '請輸入標題';
  const opts = p.options.filter((o) => o.label.trim() || o.date);
  if (opts.length < 2) return '至少要有 2 個選項';
  if (opts.length > POLL_MAX_OPTIONS) return `選項最多 ${POLL_MAX_OPTIONS} 個`;
  for (const o of opts) {
    if (o.date && !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return '選項日期格式應為 YYYY-MM-DD';
    if (o.time && !HHMM.test(o.time)) return '選項時間格式應為 HH:MM';
  }
  const keys = opts.map((o) => optionLabel(o));
  if (new Set(keys).size !== keys.length) return '選項不能重複';
  if (!DT.test(p.deadline)) return '請選擇截止時間';
  if (pollDeadlineAt(p.deadline) <= nowMs) return '截止時間要晚於現在';
  return null;
}

/** 目前狀態：進行中但已過截止＝已結束 */
export function pollState(p: Pick<PollLike, 'status' | 'deadline'>, nowMs: number): PollStatus {
  if (p.status !== 'Open') return p.status;
  return nowMs >= pollDeadlineAt(p.deadline) ? 'Closed' : 'Open';
}

/** 回覆規則：截止後（或已結束、已採用）不能改；單選只能一個；待定、帶人數依發起人設定 */
export function validateVote(p: PollLike, v: Pick<PollVoteLike, 'answer' | 'choices' | 'guests'>, nowMs: number): string | null {
  if (pollState(p, nowMs) !== 'Open') return '調查已截止，不能再改回覆';
  if (v.answer === 'Maybe' && !p.allowMaybe) return '這個調查不能選待定';
  if (!Number.isInteger(v.guests) || v.guests < 0 || v.guests > POLL_MAX_GUESTS) return `帶的人數需在 0–${POLL_MAX_GUESTS}`;
  if (v.guests > 0 && !p.allowGuests) return '這個調查不能帶人';
  if (v.answer === 'No') return null;
  const ids = new Set(p.options.map((o) => o.id));
  const choices = v.choices.filter((c) => ids.has(c));
  if (!choices.length) return '請選擇方便的選項';
  if (!p.multi && choices.length > 1) return '這個調查只能選一個';
  return null;
}

export interface OptionTally {
  option: PollOption;
  /** 參加的成員 */
  yes: string[];
  maybe: string[];
  /** 參加總人數＝參加成員＋帶的人 */
  people: number;
}
export interface PollTally {
  options: OptionTally[];
  answered: string[];
  pending: string[];
  /** 參加人數最多的選項（同票取順序在前） */
  best: string | null;
}

/** 投票統計：複選每個選項都算；帶人數算在參加的選項上；已移除的成員不算 */
export function tallyPoll(p: Pick<PollLike, 'options'>, votes: readonly PollVoteLike[], memberIds: readonly string[]): PollTally {
  const live = new Set(memberIds);
  const mine = votes.filter((v) => live.has(v.memberId));
  const options = p.options.map((option) => {
    const yes = mine.filter((v) => v.answer === 'Yes' && v.choices.includes(option.id));
    const maybe = mine.filter((v) => v.answer === 'Maybe' && v.choices.includes(option.id)).map((v) => v.memberId);
    return { option, yes: yes.map((v) => v.memberId), maybe, people: yes.reduce((n, v) => n + 1 + (v.guests || 0), 0) };
  });
  const answered = mine.map((v) => v.memberId);
  const top = options.reduce<OptionTally | null>((b, o) => (o.people > 0 && (!b || o.people > b.people) ? o : b), null);
  return { options, answered, pending: memberIds.filter((id) => !answered.includes(id)), best: top?.option.id ?? null };
}

/**
 * 採用一個選項 → 行程欄位：日期（選項的日期，或採用時指定）、時間、參加者（選這個選項「參加」的成員）。
 * 自由文字選項沒有日期時需指定。
 */
export function adoptedEvent(p: Pick<PollLike, 'id' | 'title' | 'options'>, optionId: string, votes: readonly PollVoteLike[], memberIds: readonly string[], pick?: { date?: string | null; time?: string | null }): Omit<PlanEventLike, 'id'> | string {
  const o = p.options.find((x) => x.id === optionId);
  if (!o) return '找不到這個選項';
  const date = pick?.date ?? o.date ?? null;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '請選擇行程日期';
  const time = pick?.time ?? o.time ?? null;
  if (time && !HHMM.test(time)) return '時間格式應為 HH:MM';
  const yes = tallyPoll(p, votes, memberIds).options.find((x) => x.option.id === optionId)?.yes ?? [];
  return {
    kind: 'Event', title: p.title.trim(), startDate: date, endDate: null, allDay: !time, startTime: time, repeat: 'None', remind: 'None', assignees: yes,
    source: { module: 'plans', kind: 'poll', id: p.id, label: `調查「${p.title.trim()}」` },
  };
}

/** 提醒未回覆：每天最多一次 */
export const canNudge = (p: Pick<PollLike, 'nudgedOn'>, today: string) => p.nudgedOn !== today;

const pollUrl = (id: string) => `/polls/${id}`;

/**
 * 調查的通知：進行中且還沒回覆 → 通知未回覆的人（發起人提醒時換新 key，會再推一次）；
 * 採用 → 通知參加者（不通知採用的人）。
 */
export function pollNotices(polls: readonly PollLike[], votes: readonly PollVoteLike[], memberIds: readonly string[], nowMs: number, today: string): NotifyCandidate[] {
  const out: NotifyCandidate[] = [];
  for (const p of polls) {
    const state = pollState(p, nowMs);
    if (state === 'Open') {
      const pending = tallyPoll(p, votes.filter((v) => v.pollId === p.id), memberIds).pending.filter((id) => id !== p.createdBy);
      if (!pending.length) continue;
      const end = p.deadline.replace('T', ' ').slice(5).replace('-', '/');
      out.push({
        key: `poll:ask:${p.id}:${p.nudgedOn ?? 'new'}`, category: 'Todo', title: p.nudgedOn ? `還沒回覆「${p.title}」` : `新的調查「${p.title}」`, body: `${end} 截止・選方便的時間`,
        action: 'openPoll', actionLabel: '回覆', date: today, owners: pending, ref: { pollId: p.id }, at: p.nudgedAt ?? null, url: pollUrl(p.id),
      });
    } else if (state === 'Adopted' && p.adoptedOption && p.adoptedAt && nowMs - p.adoptedAt < 7 * 86400000) {
      const o = p.options.find((x) => x.id === p.adoptedOption);
      const yes = tallyPoll(p, votes.filter((v) => v.pollId === p.id), memberIds).options.find((x) => x.option.id === p.adoptedOption)?.yes ?? [];
      const owners = yes.filter((id) => id !== p.createdBy);
      if (!o || !owners.length) continue;
      out.push({
        key: `poll:adopted:${p.id}`, category: 'Todo', title: `「${p.title}」定在 ${optionLabel(o)}`, body: '已加到家庭計劃行程', action: 'openPlan', actionLabel: '查看行程',
        date: today, owners, ref: { pollId: p.id }, at: p.adoptedAt, url: p.adoptedDate ?? o.date ? `/plans?date=${p.adoptedDate ?? o.date}` : '/plans',
      });
    }
  }
  return out;
}
