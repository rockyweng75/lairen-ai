import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_PARTS } from '../src/pet';
import { checkPetLock, petCareOutcome, petDays, petVitals, type PetCare } from '../src/petVitals';

// 台北中午 12 點＝UTC 04:00
const T0 = '2026-12-08T04:00:00.000Z';
const at = (h: number) => new Date(Date.parse(T0) + h * 3600000).toISOString();
const care = (h: number, kind: PetCare['kind'], extra: Partial<PetCare> = {}): PetCare => ({ at: at(h), kind, ...extra });

describe('petVitals 生理需求', () => {
  it('舊寵物沒有領養時間也沒照顧紀錄時不會變化', () => {
    const v = petVitals(null, [], at(500), 'fish');
    expect(v).toMatchObject({ started: false, hunger: 80, health: 100, phase: 'ok' });
  });
  it('白天隨時間下降：飢餓每小時 3', () => {
    const v = petVitals(T0, [], at(4), 'fish');
    expect(v.hunger).toBe(68);
    expect(v.energy).toBe(70);
  });
  it('晚上自己睡：精力回復、餓得慢', () => {
    const night = '2026-12-08T15:00:00.000Z'; // 台北 23 點
    const v = petVitals(night, [], new Date(Date.parse(night) + 4 * 3600000).toISOString(), 'fish');
    expect(v.energy).toBe(100);
    expect(v.hunger).toBe(74);
  });
  it('餵食：餓時有效、快飽時效果小、太飽過量會肚子痛', () => {
    expect(petVitals(T0, [care(10, 'feed', { food: 'apple' })], at(10), 'fish').effects[0]).toBe('good');
    expect(petCareOutcome(T0, [], care(1, 'feed', { food: 'apple' }), 'fish')).toBe('weak');
    const over = petVitals(T0, [care(1, 'feed'), care(1.1, 'feed'), care(1.2, 'feed')], at(1.2), 'fish');
    expect(over.effects).toEqual(['weak', 'weak', 'overdo']);
    expect(over.health).toBeLessThan(100);
  });
  it('最愛的食物補得比較多；庫存不足（全家狀態）時餵食效果減半', () => {
    const fav = petVitals(T0, [care(10, 'feed', { food: 'fish' })], at(10), 'fish');
    const norm = petVitals(T0, [care(10, 'feed', { food: 'apple' })], at(10), 'fish');
    const low = petVitals(T0, [care(10, 'feed', { food: 'apple', fam: { full: 30, mood: null, clean: null } })], at(10), 'fish');
    expect(fav.hunger - norm.hunger).toBe(10);
    expect(norm.hunger - low.hunger).toBe(15);
    expect(low.effects[0]).toBe('weak');
  });
  it('待辦落後時清潔掉得比較快', () => {
    const fam = { full: null, mood: null, clean: 20 };
    const a = petVitals(T0, [care(0, 'pat', { fam })], at(4), 'fish');
    const b = petVitals(T0, [care(0, 'pat')], at(4), 'fish');
    expect(a.clean).toBeLessThan(b.clean);
  });
  it('洗澡：髒時有效；還很乾淨或 6 小時內再洗是過量', () => {
    expect(petVitals(T0, [care(20, 'bath')], at(20), 'fish').effects[0]).toBe('good');
    expect(petCareOutcome(T0, [], care(1, 'bath'), 'fish')).toBe('overdo');
    expect(petVitals(T0, [care(20, 'bath'), care(22, 'bath')], at(22), 'fish').effects[1]).toBe('overdo');
  });
  it('睡覺：不睏沒效果；玩球：太累沒效果、一小時內玩太多是過量', () => {
    expect(petCareOutcome(T0, [], care(0.5, 'sleep'), 'fish')).toBe('none');
    expect(petVitals(T0, [care(10, 'sleep')], at(10), 'fish').effects[0]).toBe('good');
    const balls = petVitals(T0, [care(1, 'ball'), care(1.1, 'ball'), care(1.2, 'ball'), care(1.3, 'ball')], at(1.3), 'fish');
    expect(balls.effects).toEqual(['good', 'good', 'good', 'overdo']);
  });
  it('摸頭太頻繁：效果變小，再多就煩了', () => {
    const pats = Array.from({ length: 8 }, (_, i) => care(1 + i * 0.01, 'pat'));
    const v = petVitals(T0, pats, at(1.1), 'fish');
    expect(v.effects.slice(0, 3)).toEqual(['good', 'good', 'good']);
    expect(v.effects[3]).toBe('weak');
    expect(v.effects[7]).toBe('overdo');
  });
  it('沒人照顧：健康下降、病倒，24 小時沒救回就死亡', () => {
    const sick = petVitals(T0, [], at(60), 'fish');
    expect(['sick', 'down']).toContain(sick.phase);
    const down = petVitals(T0, [], at(200), 'fish');
    expect(down.phase).toBe('dead');
    expect(Date.parse(down.diedAt!) - Date.parse(down.downAt!)).toBe(24 * 3600000);
  });
  it('病倒期間照顧可以救回來', () => {
    const d = petVitals(T0, [], at(400), 'fish');
    const downAt = Date.parse(petVitals(T0, [], at(150), 'fish').downAt ?? at(150));
    expect(d.phase).toBe('dead');
    const h = (downAt - Date.parse(T0)) / 3600000 + 1;
    const saved = petVitals(T0, [care(h, 'feed'), care(h + 0.1, 'bath')], at(h + 0.2), 'fish');
    expect(saved.phase).not.toBe('dead');
    expect(saved.phase).not.toBe('down');
  });
  it('有好好照顧就不會死', () => {
    const cares: PetCare[] = [];
    for (let d = 0; d < 10; d++) for (const [h, k] of [[1, 'feed'], [5, 'ball'], [7, 'feed'], [8, 'pat']] as const) cares.push(care(d * 24 + h, k));
    for (let d = 0; d < 10; d += 2) cares.push(care(d * 24 + 6, 'bath'));
    const v = petVitals(T0, cares, at(240), 'fish');
    expect(v.phase).toBe('ok');
  });
  it('領養前的照顧紀錄不算（新寵物從頭開始）', () => {
    const v = petVitals(at(10), [care(5, 'feed'), care(5.1, 'feed'), care(5.2, 'feed')], at(10), 'fish');
    expect(v.cares).toHaveLength(0);
    expect(v.health).toBe(100);
  });
});

describe('checkPetLock 領養後鎖定', () => {
  const prev = { name: '小白', parts: DEFAULT_PET_PARTS };
  it('可以換配件、特徵', () => {
    expect(checkPetLock(prev, { name: '小白', parts: { ...DEFAULT_PET_PARTS, acc: 'bow', extra: 'wings' } as never })).toBeNull();
  });
  it('種類、名字、毛色、花紋、耳朵不能改', () => {
    expect(checkPetLock(prev, { name: '小黑', parts: DEFAULT_PET_PARTS })).toBe('領養後不能改名字');
    for (const k of ['habit', 'pattern', 'ears'] as const) expect(checkPetLock(prev, { name: '小白', parts: { ...DEFAULT_PET_PARTS, [k]: 'x' } as never })).toBe('領養後只能更換配件與背景');
    expect(checkPetLock(prev, { name: '小白', parts: { ...DEFAULT_PET_PARTS, color: 3 } })).toBe('領養後只能更換配件與背景');
  });
});

describe('petDays', () => {
  it('領養當天算第 1 天', () => {
    expect(petDays(T0, T0)).toBe(1);
    expect(petDays(T0, at(48))).toBe(3);
  });
});
