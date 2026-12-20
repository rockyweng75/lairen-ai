import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { myNotifications } from '../src/data/notifications';
import { itemsInRange } from '../src/modules/plans/data';
import { getPoll, pollView } from '../src/modules/plans/polls';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'dad' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const NOW = Date.parse('2026-12-01T10:00:00+08:00');
const mom = { id: 'mom', role: 'Admin' as const };
const dad = { id: 'dad', role: 'Member' as const };
const kid = { id: 'kid', role: 'Member' as const };
const iso = (ms: number) => new Date(ms).toISOString();

function home() {
  const d = device();
  d.run({ label: '家', ops: [
    { entity: 'module', entityId: 'plans', kind: 'create', fields: { key: 'plans', isEnabled: true } },
    ...[['mom', '媽媽', 'Admin'], ['dad', '爸爸', 'Member'], ['kid', '哥哥', 'Member']].map(([id, n, r]) => ({ entity: 'member', entityId: id, kind: 'create', fields: { displayName: n, role: r } })),
  ] } as Mutation);
  const m = d.run(mutations.createPoll({ title: '過年聚餐', options: [{ label: '晚上', date: '2027-01-30', time: '18:00' }, { label: '中午', date: '2027-01-31' }, { label: '去奶奶家' }], multi: true, allowMaybe: true, allowGuests: true, deadline: '2026-12-10T21:00' }, NOW));
  return { d, id: m.ids!.id };
}

describe('出席意願調查（#80 ②）', () => {
  it('發起 → 兩人投票（複選、帶人數）→ 採用建立行程（參加者）→ 復原一起撤銷', () => {
    const { d, id } = home();
    const p = () => getPoll(d.s, id)!;
    const [a, b] = p().options.map((o) => o.id);
    d.run(mutations.votePoll(d.s, p(), { memberId: 'dad', answer: 'Yes', choices: [a, b], guests: 2 }, NOW));
    d.run(mutations.votePoll(d.s, p(), { memberId: 'mom', answer: 'Yes', choices: [a], guests: 0 }, NOW));
    const v = pollView(d.s, id, NOW)!;
    expect(v.tally.options.map((o) => o.people)).toEqual([4, 3, 0]);
    expect(v.tally.pending).toEqual(['kid']);
    expect(v.tally.best).toBe(a);

    const adopt = d.run(mutations.adoptPoll(d.s, p(), a, {}, NOW, 'dad'));
    expect(p()).toMatchObject({ status: 'Adopted', adoptedOption: a, planEventId: adopt.ids!.eventId });
    const ev = itemsInRange(d.s, '2027-01-30', '2027-01-30', null);
    expect(ev).toHaveLength(1);
    expect(ev[0].event).toMatchObject({ title: '過年聚餐', startTime: '18:00', assignees: ['dad', 'mom'], source: { kind: 'poll', id } });
    // 同一個 operationId
    expect(new Set(adopt.ops.map((o) => (o.fields as { operationId?: string })?.operationId))).toEqual(new Set([adopt.ids!.operationId]));
    // 通知參加者（不通知採用的人）
    expect(myNotifications(d.s, mom, '2026-12-01', iso(NOW + 60000)).map((n) => n.key)).toContain(`poll:adopted:${id}`);
    expect(myNotifications(d.s, dad, '2026-12-01', iso(NOW + 60000)).map((n) => n.key)).not.toContain(`poll:adopted:${id}`);
    expect(mutations.adoptPoll(d.s, p(), b, {}, NOW, 'dad')).toMatch(/已經採用/);

    d.run(adopt.undo);
    expect(itemsInRange(d.s, '2027-01-30', '2027-01-30', null)).toHaveLength(0);
    expect(p().status).toBe('Open');
  });

  it('截止後不能改回覆；延長後可以；提前結束後不能投；每人一筆、復原回到之前', () => {
    const { d, id } = home();
    const p = () => getPoll(d.s, id)!;
    const a = p().options[0].id;
    const first = d.run(mutations.votePoll(d.s, p(), { memberId: 'kid', answer: 'Maybe', choices: [a], guests: 0 }, NOW));
    const change = d.run(mutations.votePoll(d.s, p(), { memberId: 'kid', answer: 'No', choices: [a], guests: 3 }, NOW));
    expect(Object.keys(d.s.entities.pollVote)).toHaveLength(1);
    expect(pollView(d.s, id, NOW)!.tally.options[0].maybe).toEqual([]);
    d.run(change.undo);
    expect(pollView(d.s, id, NOW)!.tally.options[0].maybe).toEqual(['kid']);
    expect(first.undo.ops[0].kind).toBe('delete');

    const late = Date.parse('2026-12-11T09:00:00+08:00');
    expect(mutations.votePoll(d.s, p(), { memberId: 'kid', answer: 'Yes', choices: [a], guests: 0 }, late)).toMatch(/已截止/);
    d.run(mutations.extendPoll(d.s, p(), '2026-12-15T21:00', late, 'dad'));
    expect(typeof mutations.votePoll(d.s, p(), { memberId: 'kid', answer: 'Yes', choices: [a], guests: 0 }, late)).toBe('object');
    d.run(mutations.closePoll(d.s, p(), 'dad'));
    expect(mutations.votePoll(d.s, p(), { memberId: 'kid', answer: 'Yes', choices: [a], guests: 0 }, late)).toMatch(/已截止/);
  });

  it('提醒未回覆：未回覆的人收到新通知（發起人不收），每天最多一次', () => {
    const { d, id } = home();
    const p = () => getPoll(d.s, id)!;
    expect(myNotifications(d.s, kid, '2026-12-01', iso(NOW)).map((n) => n.key)).toContain(`poll:ask:${id}:new`);
    expect(myNotifications(d.s, dad, '2026-12-01', iso(NOW)).some((n) => n.key.startsWith('poll:'))).toBe(false);
    d.run(mutations.nudgePoll(d.s, p(), '2026-12-02', NOW + 86400000, 'dad'));
    expect(myNotifications(d.s, kid, '2026-12-02', iso(NOW + 86400000)).map((n) => n.key)).toContain(`poll:ask:${id}:2026-12-02`);
    expect(mutations.nudgePoll(d.s, p(), '2026-12-02', NOW + 86400000 + 1000, 'dad')).toMatch(/今天已經提醒/);
    d.run(mutations.votePoll(d.s, p(), { memberId: 'kid', answer: 'No', choices: [], guests: 0 }, NOW + 86400000));
    expect(myNotifications(d.s, kid, '2026-12-02', iso(NOW + 86400000)).some((n) => n.key.startsWith('poll:'))).toBe(false);
  });

  it('管理動作在 mutation 內驗證：只有發起人或管理者', () => {
    const { d, id } = home();
    const p = () => getPoll(d.s, id)!;
    const a = p().options[0].id;
    const deny = '只有發起人或管理者可以操作';
    expect(mutations.extendPoll(d.s, p(), '2026-12-15T21:00', NOW, 'kid')).toBe(deny);
    expect(mutations.closePoll(d.s, p(), 'kid')).toBe(deny);
    expect(mutations.adoptPoll(d.s, p(), a, {}, NOW, 'kid')).toBe(deny);
    expect(mutations.nudgePoll(d.s, p(), '2026-12-01', NOW, 'kid')).toBe(deny);
    expect(mutations.deletePoll(d.s, id, 'kid')).toBe(deny);
    expect(mutations.closePoll(d.s, p(), null)).toBe(deny);
    // 發起人（紀錄作者 dad）與管理者（mom）可以
    expect(typeof mutations.closePoll(d.s, p(), 'dad')).toBe('object');
    expect(typeof mutations.nudgePoll(d.s, p(), '2026-12-01', NOW, 'mom')).toBe('object');
    expect(typeof mutations.deletePoll(d.s, id, 'mom')).toBe('object');
  });

  it('發起驗證：標題、選項、截止時間', () => {
    expect(mutations.createPoll({ title: '', options: [], multi: false, allowMaybe: false, allowGuests: false, deadline: '2026-12-10T21:00' }, NOW)).toBe('請輸入標題');
    expect(mutations.createPoll({ title: 'x', options: [{ label: 'A' }, { label: 'B' }], multi: false, allowMaybe: false, allowGuests: false, deadline: '2026-11-30T21:00' }, NOW)).toMatch(/晚於現在/);
  });
});
