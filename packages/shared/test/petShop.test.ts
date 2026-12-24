import { describe, expect, it } from 'vitest';
import { checkPet, checkPetBuy, DEFAULT_PET_PARTS, DEFAULT_PET_ROOM, DEFAULT_PET_SCENE, isPetPropUnlocked, normalizePetOwned, petPoints, petPropPrice, PET_POINTS_PER_LEVEL } from '../src';

describe('擺設的取得途徑：小窩點數兌換', () => {
  it('價格＝解鎖等級 × 40；Lv.1 與不存在的不能換', () => {
    expect(petPropPrice('sofa')).toBe(3 * PET_POINTS_PER_LEVEL);
    expect(petPropPrice('piano')).toBe(320);
    expect(petPropPrice('bed')).toBeNull();
    expect(petPropPrice('nope')).toBeNull();
  });
  it('點數＝經驗值減掉花掉的，不會小於 0', () => {
    expect(petPoints(300, {})).toBe(300);
    expect(petPoints(300, { sofa: 120, tent: 160 })).toBe(20);
    expect(petPoints(100, { piano: 320 })).toBe(0);
  });
  it('正規化只留認得的擺設與合理的點數', () => {
    expect(normalizePetOwned({ sofa: 120, bed: 0, nope: 5, tent: -1, piano: 1.5 })).toEqual({ sofa: 120 });
    expect(normalizePetOwned(null)).toEqual({});
    expect(normalizePetOwned([1])).toEqual({});
  });
  it('兌換條件：未解鎖、還沒有、點數夠', () => {
    expect(checkPetBuy('sofa', 1, {}, 120)).toBeNull();
    expect(checkPetBuy('sofa', 1, {}, 100)).toBe('點數不夠（還差 20 點）；一起做家事可以累積');
    expect(checkPetBuy('sofa', 3, {}, 999)).toBe('「沙發」已經解鎖，不用兌換');
    expect(checkPetBuy('sofa', 1, { sofa: 120 }, 999)).toBe('已經有「沙發」了');
    expect(checkPetBuy('bed', 1, {}, 999)).toBe('這個擺設不能兌換');
  });
  it('兌換過的擺設：等級不到也能用（戶外與室內都算）', () => {
    const ok = { name: '糰子', parts: DEFAULT_PET_PARTS };
    expect(isPetPropUnlocked('sofa', 1)).toBe(false);
    expect(isPetPropUnlocked('sofa', 1, { sofa: 120 })).toBe(true);
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, props: ['sofa'] } }, 1)).toMatch(/Lv.3/);
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, props: ['sofa'] } }, 1, { sofa: 120 })).toBeNull();
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, room: { ...DEFAULT_PET_ROOM, props: ['bathtub'] } } }, 1, { bathtub: 240 })).toBeNull();
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, room: { ...DEFAULT_PET_ROOM, props: ['bathtub'] } } }, 1, { sofa: 120 })).toMatch(/Lv.6/);
  });
});
