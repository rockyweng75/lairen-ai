import { describe, expect, it } from 'vitest';
import { petPersona, petRhythm, petVitals, PET_FACE_LOW, PET_RHYTHM_FROM } from '../src';

const H = 3600000;
const iso = (ms: number) => new Date(ms).toISOString();
/** 生效後的台北早上 8 點 */
const T0 = PET_RHYTHM_FROM + 8 * H;
const ids = Array.from({ length: 200 }, (_, i) => `pet-${i * 7919}`);

describe('每隻寵物的生活節奏', () => {
  it('由 id 固定推算；一天 2～3 餐、洗澡 0.5～1.5 次、無聊 3～9 小時', () => {
    expect(petRhythm('abc')).toEqual(petRhythm('abc'));
    for (const id of ids) {
      const r = petRhythm(id);
      expect(r.meals).toBeGreaterThanOrEqual(1.9); expect(r.meals).toBeLessThanOrEqual(2.8);
      expect(r.baths).toBeGreaterThanOrEqual(0.6); expect(r.baths).toBeLessThanOrEqual(1.5);
      expect(r.lonelyH).toBeGreaterThanOrEqual(3); expect(r.lonelyH).toBeLessThanOrEqual(9);
    }
    // 每隻不一樣
    expect(new Set(ids.map((id) => JSON.stringify(petRhythm(id)))).size).toBeGreaterThan(100);
  });

  it('個性讓範圍偏一邊：貪吃吃得多、好動容易髒、黏人很快想找人、獨立待得久', () => {
    for (const id of ids) {
      const p = petPersona(id), r = petRhythm(id);
      if (p === 'greedy') expect(r.meals).toBeGreaterThanOrEqual(2.5);
      if (p === 'active') expect(r.baths).toBeGreaterThanOrEqual(1.1);
      if (p === 'clingy') expect(r.lonelyH).toBeLessThanOrEqual(4.5);
      if (p === 'independent') expect(r.lonelyH).toBeGreaterThanOrEqual(7);
    }
  });

  it('生效前照舊規則推算（現有寵物不會因改版變差）', () => {
    const ad = iso(PET_RHYTHM_FROM - 48 * H), at = iso(PET_RHYTHM_FROM - H), r = petRhythm('x');
    expect(petVitals(ad, [], at, 'fish', r)).toEqual(petVitals(ad, [], at, 'fish'));
  });

  it('飢餓依餐數下降：餐數多的餓得快', () => {
    const ad = iso(T0), at = iso(T0 + 6 * H);
    const fast = petVitals(ad, [], at, 'fish', { meals: 3, baths: 1, lonelyH: 5 }), slow = petVitals(ad, [], at, 'fish', { meals: 2, baths: 1, lonelyH: 5 });
    expect(fast.hunger).toBeLessThan(slow.hunger);
    expect(Math.round(80 - slow.hunger)).toBe(Math.round(6 * (2 * 35) / 19.5));
  });

  it('沒人理滿 lonelyH 個醒著的小時就無聊；理牠一下就重新計時', () => {
    const r = { meals: 2, baths: 1, lonelyH: 4 }, ad = iso(T0);
    expect(petVitals(ad, [], iso(T0 + 3 * H), 'fish', r).fun).toBeGreaterThanOrEqual(PET_FACE_LOW);
    expect(petVitals(ad, [], iso(T0 + 4 * H), 'fish', r).fun).toBeLessThan(PET_FACE_LOW);
    const pat = [{ at: iso(T0 + 3 * H), kind: 'pat' as const }];
    expect(petVitals(ad, pat, iso(T0 + 6 * H), 'fish', r).fun).toBeGreaterThanOrEqual(PET_FACE_LOW);
    expect(petVitals(ad, pat, iso(T0 + 7 * H), 'fish', r).fun).toBeLessThan(PET_FACE_LOW);
  });

  it('晚上睡覺不算沒人理', () => {
    const r = { meals: 2, baths: 1, lonelyH: 4 };
    // 台北 21 點理過，隔天 7 點醒來後再 3 小時（共醒著 4 小時）才無聊
    const t21 = PET_RHYTHM_FROM + 21 * H, ad = iso(t21 - H), care = [{ at: iso(t21), kind: 'pat' as const }];
    expect(petVitals(ad, care, iso(t21 + 12 * H), 'fish', r).fun).toBeGreaterThanOrEqual(PET_FACE_LOW);
    expect(petVitals(ad, care, iso(t21 + 13 * H), 'fish', r).fun).toBeLessThan(PET_FACE_LOW);
  });
});
