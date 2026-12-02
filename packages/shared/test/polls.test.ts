import { describe, expect, it } from 'vitest';
import { adoptedEvent, canNudge, optionLabel, pollNotices, pollState, tallyPoll, validatePoll, validateVote, type PollLike, type PollVoteLike } from '../src';

const NOW = Date.parse('2026-12-01T10:00:00+08:00');
const poll = (p: Partial<PollLike> = {}): PollLike => ({
  id: 'p1', title: '過年聚餐', multi: true, allowMaybe: true, allowGuests: true, deadline: '2026-12-10T21:00', createdBy: 'dad', status: 'Open',
  options: [{ id: 'a', label: '晚上', date: '2027-01-30', time: '18:00' }, { id: 'b', label: '中午', date: '2027-01-31', time: null }, { id: 'c', label: '去奶奶家' }],
  ...p,
});
const members = ['dad', 'mom', 'kid', 'grandma'];

describe('出席意願調查', () => {
  it('建立驗證：標題、至少 2 個選項、截止要晚於現在、不能重複', () => {
    expect(validatePoll({ title: ' ', options: poll().options, deadline: '2026-12-10T21:00' }, NOW)).toBe('請輸入標題');
    expect(validatePoll({ title: 'x', options: [{ id: 'a', label: 'A' }], deadline: '2026-12-10T21:00' }, NOW)).toMatch(/2 個選項/);
    expect(validatePoll({ title: 'x', options: poll().options, deadline: '2026-12-01T09:00' }, NOW)).toMatch(/晚於現在/);
    expect(validatePoll({ title: 'x', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'A' }], deadline: '2026-12-10T21:00' }, NOW)).toMatch(/重複/);
    expect(validatePoll(poll(), NOW)).toBeNull();
    expect(optionLabel(poll().options[0])).toBe('1/30（六） 晚上 18:00');
  });

  it('投票統計：複選每個選項都算、帶人數算在參加的選項、待定另計、已移除成員不算', () => {
    const votes: PollVoteLike[] = [
      { pollId: 'p1', memberId: 'dad', answer: 'Yes', choices: ['a', 'b'], guests: 2 },
      { pollId: 'p1', memberId: 'mom', answer: 'Yes', choices: ['a'], guests: 0 },
      { pollId: 'p1', memberId: 'kid', answer: 'Maybe', choices: ['b'], guests: 0 },
      { pollId: 'p1', memberId: 'gone', answer: 'Yes', choices: ['b'], guests: 5 },
    ];
    const t = tallyPoll(poll(), votes, members);
    expect(t.options.map((o) => o.people)).toEqual([4, 3, 0]);
    expect(t.options[1].maybe).toEqual(['kid']);
    expect(t.pending).toEqual(['grandma']);
    expect(t.best).toBe('a');
  });

  it('回覆規則：截止後不能改、單選只能一個、待定與帶人依設定', () => {
    const v = { answer: 'Yes' as const, choices: ['a'], guests: 0 };
    expect(validateVote(poll(), v, NOW)).toBeNull();
    expect(validateVote(poll(), v, Date.parse('2026-12-10T21:00:00+08:00'))).toMatch(/已截止/);
    expect(validateVote(poll({ status: 'Closed' }), v, NOW)).toMatch(/已截止/);
    expect(validateVote(poll({ multi: false }), { ...v, choices: ['a', 'b'] }, NOW)).toMatch(/只能選一個/);
    expect(validateVote(poll({ allowMaybe: false }), { ...v, answer: 'Maybe' }, NOW)).toMatch(/待定/);
    expect(validateVote(poll({ allowGuests: false }), { ...v, guests: 1 }, NOW)).toMatch(/不能帶人/);
    expect(validateVote(poll(), { answer: 'No', choices: [], guests: 0 }, NOW)).toBeNull();
    expect(validateVote(poll(), { answer: 'Yes', choices: [], guests: 0 }, NOW)).toMatch(/選擇/);
    expect(pollState(poll(), Date.parse('2026-12-11T00:00:00+08:00'))).toBe('Closed');
  });

  it('採用：建立行程（參加者＝選這個選項參加的成員）；自由文字選項要指定日期', () => {
    const votes: PollVoteLike[] = [
      { pollId: 'p1', memberId: 'dad', answer: 'Yes', choices: ['a'], guests: 0 },
      { pollId: 'p1', memberId: 'mom', answer: 'Maybe', choices: ['a'], guests: 0 },
      { pollId: 'p1', memberId: 'kid', answer: 'Yes', choices: ['a', 'c'], guests: 0 },
    ];
    expect(adoptedEvent(poll(), 'a', votes, members)).toMatchObject({ kind: 'Event', title: '過年聚餐', startDate: '2027-01-30', startTime: '18:00', allDay: false, assignees: ['dad', 'kid'], source: { kind: 'poll', id: 'p1' } });
    expect(adoptedEvent(poll(), 'c', votes, members)).toBe('請選擇行程日期');
    expect(adoptedEvent(poll(), 'c', votes, members, { date: '2027-02-06' })).toMatchObject({ startDate: '2027-02-06', allDay: true, assignees: ['kid'] });
  });

  it('通知：未回覆者收到（不含發起人），提醒後換新 key；採用後通知參加者；每天最多提醒一次', () => {
    const votes: PollVoteLike[] = [{ pollId: 'p1', memberId: 'mom', answer: 'Yes', choices: ['a'], guests: 0 }];
    const ask = pollNotices([poll()], votes, members, NOW, '2026-12-01');
    expect(ask[0]).toMatchObject({ key: 'poll:ask:p1:new', owners: ['kid', 'grandma'] });
    const nudged = pollNotices([poll({ nudgedOn: '2026-12-02', nudgedAt: NOW })], votes, members, NOW, '2026-12-02');
    expect(nudged[0].key).toBe('poll:ask:p1:2026-12-02');
    expect(canNudge({ nudgedOn: '2026-12-02' }, '2026-12-02')).toBe(false);
    expect(canNudge({ nudgedOn: '2026-12-02' }, '2026-12-03')).toBe(true);
    const adopted = pollNotices([poll({ status: 'Adopted', adoptedOption: 'a', adoptedAt: NOW })], [...votes, { pollId: 'p1', memberId: 'dad', answer: 'Yes', choices: ['a'], guests: 0 }], members, NOW, '2026-12-01');
    expect(adopted[0]).toMatchObject({ key: 'poll:adopted:p1', owners: ['mom'] });
  });
});
