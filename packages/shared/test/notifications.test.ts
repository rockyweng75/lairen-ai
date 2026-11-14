import { describe, expect, it } from 'vitest';
import { afterQuiet, DEFAULT_RULES, DEFAULT_SETTINGS, nextDigest, planDeliveries, visibleNotifications, type NotifyCandidate, type NotifyStateRow } from '../src/notifications';

const at = (s: string) => Date.parse(`${s}+08:00`);
const c = (p: Partial<NotifyCandidate>): NotifyCandidate => ({ key: 'k', category: 'Expiry', title: '牛奶 2 天後到期', body: '', action: null, actionLabel: null, date: '2026-11-13', owners: [], ref: {}, ...p });
const me = { id: 'dad', role: 'Member' as const };

describe('通知', () => {
  it('對象：管理者類別一般成員看不到；負責人只給被指派者', () => {
    const list = [c({ key: 'b', category: 'Budget' }), c({ key: 't1', category: 'Todo', owners: ['mom'] }), c({ key: 't2', category: 'Todo', owners: ['dad'] }), c({ key: 't3', category: 'Todo' })];
    expect(visibleNotifications(list, DEFAULT_RULES, new Map(), me, '2026-11-13T00:00:00Z').map((n) => n.key)).toEqual(['t2', 't3']);
    const rules = { ...DEFAULT_RULES, Budget: { ...DEFAULT_RULES.Budget, audience: 'All' as const } };
    expect(visibleNotifications(list, rules, new Map(), me, '2026-11-13T00:00:00Z').map((n) => n.key)).toContain('b');
  });

  it('完成、略過隱藏；明天再提醒到時間才出現', () => {
    const st = (key: string, p: Partial<NotifyStateRow>): [string, NotifyStateRow] => [key, { key, state: 'Open', readAt: null, snoozeUntil: null, ...p }];
    const states = new Map([st('a', { state: 'Done' }), st('b', { state: 'Dismissed' }), st('s', { state: 'Snoozed', snoozeUntil: '2026-11-14T00:00:00Z' }), st('r', { readAt: '2026-11-13T00:00:00Z' })]);
    const list = ['a', 'b', 's', 'r', 'n'].map((key) => c({ key }));
    expect(visibleNotifications(list, DEFAULT_RULES, states, me, '2026-11-13T05:00:00Z').map((n) => `${n.key}${n.read ? '✓' : ''}`)).toEqual(['n', 'r✓']);
    expect(visibleNotifications(list, DEFAULT_RULES, states, me, '2026-11-14T01:00:00Z').map((n) => n.key)).toEqual(['n', 's', 'r']);
  });

  it('勿擾跨午夜：23:30 延到 07:00；摘要時間取下一次', () => {
    expect(afterQuiet(at('2026-11-13T23:30:00'), DEFAULT_SETTINGS)).toBe(at('2026-11-14T07:00:00'));
    expect(afterQuiet(at('2026-11-14T06:00:00'), DEFAULT_SETTINGS)).toBe(at('2026-11-14T07:00:00'));
    expect(afterQuiet(at('2026-11-14T12:00:00'), DEFAULT_SETTINGS)).toBe(at('2026-11-14T12:00:00'));
    expect(nextDigest(at('2026-11-13T09:00:00'), DEFAULT_SETTINGS)).toBe(at('2026-11-14T08:00:00'));
    expect(nextDigest(at('2026-11-13T07:59:00'), DEFAULT_SETTINGS)).toBe(at('2026-11-13T08:00:00'));
  });

  it('推播計畫：Push 個別、Digest 合併、Off 不送、已送過不重送、勿擾內延後', () => {
    const list = visibleNotifications([
      c({ key: 'e1', category: 'Expiry' }),
      c({ key: 'e2', category: 'Expiry', date: '2026-11-15' }),
      c({ key: 's1', category: 'Stock', title: '衛生紙不足' }),
      c({ key: 's2', category: 'Stock', title: '洗碗精不足' }),
      c({ key: 't1', category: 'Todo' }),
      c({ key: 'old', category: 'Expiry' }),
    ], DEFAULT_RULES, new Map(), me, '2026-11-13T00:00:00Z');
    const prefs = { Stock: 'Digest', Expiry: 'Push', Maintenance: 'Push', Todo: 'Off', Budget: 'Push', Vehicle: 'Push' } as const;
    const plan = planDeliveries(list, prefs, DEFAULT_SETTINGS, at('2026-11-13T23:00:00'), new Set(['old']));
    expect(plan.map((p) => [p.id.startsWith('digest') ? 'digest' : p.id, new Date(p.at + 8 * 3600000).toISOString().slice(5, 16)])).toEqual([
      ['e1', '11-14T07:00'],
      ['digest', '11-14T08:00'],
      ['e2', '11-15T08:00'],
    ]);
    expect(plan[1]).toMatchObject({ title: '今日摘要：2 則提醒', body: '衛生紙不足、洗碗精不足', keys: ['s1', 's2'] });
  });
});
