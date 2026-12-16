import { describe, expect, it } from 'vitest';
import { PET_MOTIONS } from '../src/pet';
import { PET_A11Y_MOTION, petCareA11y, petNeedsText, petReactA11y, petStageLabel } from '../src/petA11y';

const v = { hunger: 80, clean: 80, energy: 80, fun: 80, health: 100, phase: 'ok' as const };

describe('無障礙描述（issue 211）', () => {
  it('狀態描述', () => {
    expect(petStageLabel('小藍', v)).toBe('小藍，心情很好');
    expect(petNeedsText({ ...v, hunger: 20, fun: 10 })).toBe('有點餓、想玩');
    expect(petNeedsText({ ...v, phase: 'down' })).toBe('病倒了，需要照顧');
    expect(petNeedsText(null)).toBe('心情很好');
  });
  it('家事反應', () => { expect(petReactA11y('小藍', 'todo')).toBe('完成待辦，小藍開心地跳了起來'); });
  it('照顧後的反應', () => {
    expect(petCareA11y('小藍', 'pat', 'good')).toBe('小藍舒服地瞇起眼睛');
    expect(petCareA11y('小藍', 'feed', 'weak')).toBe('小藍開心地吃光了（效果小一點）');
    expect(petCareA11y('小藍', 'feed', 'none')).toBe('小藍現在不需要吃東西');
    expect(petCareA11y('小藍', 'ball', 'overdo')).toContain('受不了');
  });
  it('螢幕閱讀器模式的動作都是一般動作', () => {
    const names = new Set(PET_MOTIONS.map((m) => m[0]));
    for (const m of Object.values(PET_A11Y_MOTION)) expect(names.has(m) || ['lick', 'spin'].includes(m)).toBe(true);
  });
});
