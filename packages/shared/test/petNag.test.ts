import { describe, expect, it } from 'vitest';
import { petNagMarkSeen, petNagPick, petNagSeenToday, petNagText, type PetNag } from '../src/petNag';

const E = (id: string, days: number): PetNag => ({ key: `exp:${id}`, kind: 'expiry', itemId: id, name: id, days });
const R = (id: string): PetNag => ({ key: `low:${id}`, kind: 'restock', itemId: id, name: id });

describe('寵物提醒家事（issue 204）', () => {
  it('先提最急的快過期，再提補貨；超過 3 天的不提', () => {
    expect(petNagPick([R('衛生紙'), E('牛奶', 2), E('豆腐', -1), E('蛋', 5)], [])?.name).toBe('豆腐');
    expect(petNagPick([R('衛生紙'), E('蛋', 5)], [])?.name).toBe('衛生紙');
    expect(petNagPick([E('蛋', 5)], [])).toBeNull();
  });
  it('今天提過的不再提，換日重新算', () => {
    const s = petNagMarkSeen(null, '2026-12-16', 'exp:牛奶');
    expect(petNagPick([E('牛奶', 1), R('米')], petNagSeenToday(s, '2026-12-16'))?.name).toBe('米');
    expect(petNagSeenToday(s, '2026-12-17')).toEqual([]);
    expect(petNagMarkSeen(s, '2026-12-16', 'exp:牛奶').keys).toEqual(['exp:牛奶']);
  });
  it('文字', () => {
    expect(petNagText(E('牛奶', 0))).toBe('聞到怪味…牛奶今天到期');
    expect(petNagText(E('牛奶', -2))).toBe('聞到怪味…牛奶已經過期了');
    expect(petNagText(E('牛奶', 2))).toBe('聞到怪味…牛奶再 2 天到期');
    expect(petNagText(R('米'))).toBe('扒扒櫃子：米好像快沒了');
  });
});
