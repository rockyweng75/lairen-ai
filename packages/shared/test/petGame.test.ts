import { describe, expect, it } from 'vitest';
import { petGameBest, petGameCare } from '../src/petGame';

describe('小遊戲（issue 208）', () => {
  it('玩完算一次玩的照顧，中途結束不算', () => {
    expect(petGameCare({ found: false, tries: 3 })).toBe('ball');
    expect(petGameCare({ score: 0 })).toBe('ball');
    expect(petGameCare({ cancel: true })).toBeNull();
  });
  it('最高分', () => {
    expect(petGameBest(undefined, { score: 5 })).toEqual({ best: 5, record: true });
    expect(petGameBest(8, { score: 5 })).toEqual({ best: 8, record: false });
    expect(petGameBest(8, { score: 8 })).toEqual({ best: 8, record: false });
    expect(petGameBest(8, { cancel: true, score: 20 })).toEqual({ best: 8, record: false });
  });
});
