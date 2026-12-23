import { describe, expect, it } from 'vitest';
import { petForecast, petNeedForecast, petPushes, petVitals, DEFAULT_PET_PUSH, PET_FACE_LOW, PET_LAST_CALL_H, type PetPushPet } from '../src';

const H = 3600000;
const T0 = Date.parse('2026-12-01T00:00:00Z');
const pet = (x: Partial<PetPushPet> = {}): PetPushPet => ({ id: 'p1', name: '小米', mine: true, adoptedAt: new Date(T0).toISOString(), cares: [], favorite: 'fish', ...x });

describe('issue 200 寵物狀態推播', () => {
  it('沒人照顧：先生病再病倒，時間與狀態推算一致', () => {
    const f = petForecast(pet().adoptedAt, [], T0, 'fish')!;
    expect(f.sickAt).not.toBeNull();
    expect(f.downAt).not.toBeNull();
    expect(f.sickAt!).toBeLessThan(f.downAt!);
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(petVitals(pet().adoptedAt, [], iso(f.sickAt!), 'fish').health).toBeLessThan(40);
    expect(petVitals(pet().adoptedAt, [], iso(f.sickAt! - H), 'fish').health).toBeGreaterThanOrEqual(40);
    expect(petVitals(pet().adoptedAt, [], iso(f.downAt!), 'fish').phase).toBe('down');
  });

  it('同樣的資料、不同的現在時間，算出的時間一樣（key 穩定）', () => {
    const a = petForecast(pet().adoptedAt, [], T0, 'fish')!, b = petForecast(pet().adoptedAt, [], T0 + 10 * H, 'fish')!;
    expect(b).toEqual(a);
  });

  it('自己的：生病、病倒、病倒滿 18 小時；家人的只推病倒', () => {
    const f = petForecast(pet().adoptedAt, [], T0, 'fish')!;
    // 72 小時內才預排：剛領養時排到病倒；快病倒時連「剩 6 小時」一起排
    expect(petPushes([pet()], DEFAULT_PET_PUSH, T0, {}).map((p) => p.id.split(':')[2])).toEqual(['sick', 'down']);
    const now = f.sickAt! + H;
    const mine = petPushes([pet()], DEFAULT_PET_PUSH, now, {});
    expect(mine.map((p) => p.id.split(':')[2])).toEqual(['sick', 'down', 'last']);
    expect(mine[0].at).toBe(now);
    expect(mine[0].body).toBe('小米需要照顧');
    expect(mine[0].url).toBe('/pet');
    expect(mine[2].at).toBe(f.downAt! + PET_LAST_CALL_H * H);
    const fam = petPushes([pet({ mine: false })], DEFAULT_PET_PUSH, now, {});
    expect(fam.map((p) => p.id.split(':')[2])).toEqual(['down', 'last']);
    expect(fam[0].url).toBe('/pet?id=p1');
  });

  it('設定關掉不推；已送過不重送；12 小時內同種不重複', () => {
    expect(petPushes([pet()], { mine: false, family: true }, T0, {})).toEqual([]);
    expect(petPushes([pet({ mine: false })], { mine: true, family: false }, T0, {})).toEqual([]);
    const plan = petPushes([pet()], DEFAULT_PET_PUSH, T0, {});
    const sick = plan[0];
    expect(petPushes([pet()], DEFAULT_PET_PUSH, T0, { [sick.id]: sick.at }).some((p) => p.id === sick.id)).toBe(false);
    // 另一次生病（不同 key）但離上次送出不到 12 小時：不推
    expect(petPushes([pet()], DEFAULT_PET_PUSH, T0, { 'pet:p1:sick:1': sick.at - 3 * H }).some((p) => p.id.includes(':sick:'))).toBe(false);
  });

  it('剛照顧過就往後延；照顧後不在 72 小時內生病就不排', () => {
    const fed = [0, 6, 12, 18, 24, 30].map((h) => ({ at: new Date(T0 + h * H).toISOString(), kind: 'feed' as const, food: 'fish' }));
    const a = petForecast(pet().adoptedAt, [], T0, 'fish')!, b = petForecast(pet().adoptedAt, fed, T0 + 30 * H, 'fish')!;
    expect(b.sickAt ?? Infinity).toBeGreaterThan(a.sickAt!);
  });

  it('過世、還沒開始算的不推；勿擾往後延', () => {
    expect(petPushes([pet({ adoptedAt: null })], DEFAULT_PET_PUSH, T0, {})).toEqual([]);
    expect(petPushes([pet()], DEFAULT_PET_PUSH, T0 + 30 * 24 * H, {})).toEqual([]);
    const later = petPushes([pet()], DEFAULT_PET_PUSH, T0, {}, (ms) => ms + 5 * H);
    const base = petPushes([pet()], DEFAULT_PET_PUSH, T0, {});
    expect(later[0].at).toBe(base[0].at + 5 * H);
  });
});

describe('寵物缺需求推播', () => {
  const iso = (ms: number) => new Date(ms).toISOString();
  const NEED = { ...DEFAULT_PET_PUSH, need: true };

  it('沒人照顧：算出各需求第一次低於門檻的整點，且在生病之前', () => {
    const nf = petNeedForecast(pet().adoptedAt, [], T0, 'fish')!;
    const f = petForecast(pet().adoptedAt, [], T0, 'fish')!;
    expect(nf.hungry).toBeDefined();
    const v = petVitals(pet().adoptedAt, [], iso(nf.hungry!), 'fish'), v0 = petVitals(pet().adoptedAt, [], iso(nf.hungry! - H), 'fish');
    expect(v.hunger).toBeLessThan(PET_FACE_LOW);
    expect(v0.hunger).toBeGreaterThanOrEqual(PET_FACE_LOW);
    for (const at of Object.values(nf)) expect(at!).toBeLessThan(f.sickAt!);
  });

  it('預設不推；開啟後推「肚子餓了」，只推自己的，連到寵物頁', () => {
    expect(petPushes([pet()], DEFAULT_PET_PUSH, T0, {}).some((p) => p.id.includes(':need-'))).toBe(false);
    const plan = petPushes([pet()], NEED, T0, {}).filter((p) => p.id.includes(':need-'));
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.some((p) => p.body.startsWith('小米肚子餓了'))).toBe(true);
    expect(plan.every((p) => p.url === '/pet')).toBe(true);
    expect(petPushes([pet({ mine: false })], NEED, T0, {}).some((p) => p.id.includes(':need-'))).toBe(false);
  });

  it('同一時間的需求合成一則；已送過不重送；勿擾往後延', () => {
    const plan = petPushes([pet()], NEED, T0, {}).filter((p) => p.id.includes(':need-'));
    for (const p of plan) if (p.keys.length > 1) expect(p.body).toContain('，也');
    const first = plan[0];
    const again = petPushes([pet()], NEED, T0, Object.fromEntries(first.keys.map((k) => [k, first.at])));
    expect(again.some((p) => first.keys.includes(p.id))).toBe(false);
    const later = petPushes([pet()], NEED, T0, {}, (ms) => ms + 5 * H).filter((p) => p.id.includes(':need-'));
    expect(later[0].at).toBe(first.at + 5 * H);
  });

  it('剛餵過就不會馬上推餓', () => {
    const fed = [{ at: iso(T0 + 10 * H), kind: 'feed' as const, food: 'fish' }];
    const a = petNeedForecast(pet().adoptedAt, [], T0 + 10 * H, 'fish')!, b = petNeedForecast(pet().adoptedAt, fed, T0 + 10 * H, 'fish')!;
    expect(b.hungry ?? Infinity).toBeGreaterThan(a.hungry ?? T0 + 10 * H);
  });

  it('病倒、過世不推需求', () => {
    const f = petForecast(pet().adoptedAt, [], T0, 'fish')!;
    expect(petNeedForecast(pet().adoptedAt, [], f.downAt! + H, 'fish')).toBeNull();
  });
});
