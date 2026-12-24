import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { petStageMove,
  checkPet, DEFAULT_PET_PARTS, DEFAULT_PET_ROOM, DEFAULT_PET_SCENE, normalizePet, PET_OUT_CHANCE, PET_ROOM_WALLS, PET_STAY_LINES, PET_STAY_SLOT_MIN, PET_YARD_FARS,
  petPersona, petSceneLayers, petSeasonNow, petSpaceScene, petStayNow, type PetArtColors, type PetScene, type PetStayInput,
} from '../src';

const tokens = JSON.parse(readFileSync(resolve(__dirname, '../../../design/tokens.json'), 'utf8'));
const C: PetArtColors = { palettes: tokens.pet.palettes.map((p: { value: string[] }) => p.value), art: tokens.pet.art };
const NOON = Date.parse('2026-10-05T04:00:00Z'); // 台北 12:00
const base: PetStayInput = { petId: 'p1', stay: 'auto', sky: 'sunny', climate: null, time: 'day', nowMs: NOON };

describe('寵物的家：季節', () => {
  it('依台北月份：3–5 春、6–8 夏、9–11 秋、12–2 冬（跨日以台北時間為準）', () => {
    expect(petSeasonNow(Date.parse('2026-03-01T00:00:00Z'))).toBe('spring');
    expect(petSeasonNow(Date.parse('2026-05-31T15:59:00Z'))).toBe('spring');
    expect(petSeasonNow(Date.parse('2026-05-31T16:00:00Z'))).toBe('summer'); // 台北 6/1 0:00
    expect(petSeasonNow(Date.parse('2026-09-15T00:00:00Z'))).toBe('autumn');
    expect(petSeasonNow(Date.parse('2026-12-23T00:00:00Z'))).toBe('winter');
    expect(petSeasonNow(Date.parse('2027-02-28T00:00:00Z'))).toBe('winter');
  });
});

describe('寵物的家：室內與戶外', () => {
  it('室內場景取 room 的地板、擺設、位置，時段天氣共用；戶外不變', () => {
    const sc: PetScene = { ...DEFAULT_PET_SCENE, weather: 'rain', layout: { plant: 300 }, room: { wall: 'mint', ground: 'carpet', props: ['bed', 'sofa'], layout: { sofa: 100 } } };
    const inn = petSpaceScene(sc, 'in');
    expect(inn).toMatchObject({ far: 'window', ground: 'carpet', props: ['bed', 'sofa'], layout: { sofa: 100 }, weather: 'rain' });
    expect(petSpaceScene({ ...sc, room: { ...sc.room!, layout: undefined } }, 'in').layout).toBeUndefined();
    expect(petSpaceScene(sc, 'out')).toBe(sc);
    expect(PET_YARD_FARS.some((o) => o[0] === 'window')).toBe(false);
  });

  it('舊資料：遠景是室內 → 搬進 room、戶外用山丘、固定待在室內', () => {
    const { scene } = normalizePet(undefined, { time: 'auto', season: 'spring', weather: 'sunny', far: 'window', ground: 'carpet', props: ['bed', 'sofa', 'lamp', 'ball'], layout: { sofa: 120 } });
    expect(scene.room).toEqual({ wall: 'cream', ground: 'carpet', props: ['bed', 'sofa', 'ball'], layout: { sofa: 120 } });
    expect(scene).toMatchObject({ far: 'hill', ground: 'grass', props: ['lamp', 'ball'], stay: 'in' });
    expect(scene.layout).toBeUndefined();
    expect(petSpaceScene(scene, 'in')).toMatchObject({ far: 'window', ground: 'carpet' });
  });

  it('舊資料：戶外場景 → 室內帶同樣的傢俱（不含戶外擺設），寵物自己決定', () => {
    const { scene } = normalizePet(undefined, { time: 'auto', season: 'spring', weather: 'sunny', far: 'sea', ground: 'sand', props: ['bed', 'tree', 'flowers', 'bowl'] });
    expect(scene.room).toEqual({ wall: 'cream', ground: 'wood', props: ['bed', 'bowl'] });
    expect(scene).toMatchObject({ far: 'sea', props: ['bed', 'tree', 'flowers', 'bowl'], stay: 'auto' });
    expect(normalizePet(undefined, { far: 'hill', props: ['tree'] } as never).scene.room?.props).toEqual(DEFAULT_PET_ROOM.props);
  });

  it('新資料：room、stay 保留；不認得的值用預設', () => {
    const { scene } = normalizePet(undefined, { ...DEFAULT_PET_SCENE, stay: 'out', room: { wall: 'peach', ground: 'brick', props: ['sofa', 'x' as never], layout: { sofa: 999, bed: 60 } } });
    expect(scene.stay).toBe('out');
    expect(scene.room).toEqual({ wall: 'peach', ground: 'brick', props: ['sofa'], layout: { bed: 60 } });
    expect(normalizePet(undefined, { ...DEFAULT_PET_SCENE, stay: 'x' as never, room: { wall: 'x', ground: 'grass', props: [] } as never }).scene).toMatchObject({ stay: 'auto', room: { wall: 'cream', ground: 'wood', props: [] } });
  });

  it('驗證室內：牆面、地板、擺設的解鎖等級與位置', () => {
    const ok = { name: '糰子', parts: DEFAULT_PET_PARTS };
    const sc = (room: Partial<PetScene['room']>, more: Partial<PetScene> = {}) => ({ ...ok, scene: { ...DEFAULT_PET_SCENE, ...more, room: { ...DEFAULT_PET_ROOM, ...room } as PetScene['room'] } });
    expect(checkPet({ ...ok, scene: DEFAULT_PET_SCENE }, 1)).toBeNull();
    expect(checkPet(sc({ wall: 'peach' }), 1)).toBe('牆面「蜜桃」要 Lv.2 才能用');
    expect(checkPet(sc({ wall: 'x' as never }), 9)).toBe('牆面的選項不正確');
    expect(checkPet(sc({ ground: 'grass' as never }), 9)).toBe('室內地板的選項不正確');
    expect(checkPet(sc({ props: ['sofa'] }), 1)).toBe('擺設「沙發」要 Lv.3 才能用');
    expect(checkPet(sc({ props: ['x' as never] }), 9)).toBe('室內擺設不正確');
    expect(checkPet(sc({ layout: { bed: 999 } }), 9)).toBe('擺設位置不正確');
    expect(checkPet(sc({}, { stay: 'x' as never }), 9)).toBe('寵物待的地方不正確');
  });

  it('室內每種牆面、雷雨、起霧都畫得出來，顏色來自 tokens；牆面會改變畫面', () => {
    const svg = (sc: PetScene, t: 'day' | 'night' = 'day') => { const s = petSceneLayers(sc, t, C); return s.layers.mid + s.layers.far + s.fx; };
    const walls = PET_ROOM_WALLS.map(([wall]) => svg(petSpaceScene({ ...DEFAULT_PET_SCENE, room: { ...DEFAULT_PET_ROOM, wall } }, 'in')));
    for (const w of walls) expect(w).not.toMatch(/undefined|NaN/);
    expect(new Set(walls).size).toBe(PET_ROOM_WALLS.length);
    for (const weather of ['storm', 'fog'] as const) for (const t of ['day', 'night'] as const) expect(svg({ ...DEFAULT_PET_SCENE, weather }, t)).not.toMatch(/undefined|NaN/);
    expect(svg({ ...DEFAULT_PET_SCENE, weather: 'fog' })).not.toBe(svg({ ...DEFAULT_PET_SCENE, weather: 'cloudy' }));
    expect(petSceneLayers({ ...DEFAULT_PET_SCENE, weather: 'storm' }, 'day', C).refl).toBe(true);
  });
});

describe('寵物的家：自己決定待在哪', () => {
  it('固定室內／戶外不受天氣影響', () => {
    expect(petStayNow({ ...base, stay: 'in' })).toEqual({ space: 'in', why: 'fixed' });
    expect(petStayNow({ ...base, stay: 'out', sky: 'storm', time: 'night' })).toEqual({ space: 'out', why: 'fixed' });
  });

  it('睡覺、夜晚、雨、雷雨、雪、太熱、太冷都進屋', () => {
    expect(petStayNow({ ...base, sleeping: true }).why).toBe('sleep');
    expect(petStayNow({ ...base, time: 'night' }).why).toBe('night');
    for (const sky of ['rain', 'storm', 'snow'] as const) expect(petStayNow({ ...base, sky })).toEqual({ space: 'in', why: sky });
    expect(petStayNow({ ...base, climate: 'hot' })).toEqual({ space: 'in', why: 'hot' });
    expect(petStayNow({ ...base, climate: 'cold' })).toEqual({ space: 'in', why: 'cold' });
  });

  it('天氣好：同一個 90 分鐘內結果固定，一天中會進進出出；好動的比愛睡的常出去', () => {
    const slot = PET_STAY_SLOT_MIN * 60000;
    const at = (petId: string, i: number) => petStayNow({ ...base, petId, nowMs: NOON + i * slot });
    expect(at('p1', 0)).toEqual(petStayNow({ ...base, nowMs: NOON + slot - 1 - (NOON % slot) }));
    for (const w of ['fog', 'cloudy', 'sunny'] as const) expect(['play', 'rest']).toContain(petStayNow({ ...base, sky: w }).why);
    const ids = Array.from({ length: 400 }, (_, i) => `pet-${i}`);
    const rate = (who: string) => { const list = ids.filter((id) => petPersona(id) === who); let out = 0, n = 0; for (const id of list) for (let i = 0; i < 20; i++) { n++; if (at(id, i).space === 'out') out++; } return out / n; };
    const active = rate('active'), sleepy = rate('sleepy');
    expect(Math.abs(active - PET_OUT_CHANCE.active)).toBeLessThan(0.08);
    expect(Math.abs(sleepy - PET_OUT_CHANCE.sleepy)).toBeLessThan(0.08);
    const day = Array.from({ length: 8 }, (_, i) => at('pet-7', i).space);
    expect(new Set(day).size).toBe(2);
  });
});

describe('串門子：去朋友家', () => {
  const at = (where: string, space: 'in' | 'out' = 'out', pet = 'mom') => ({ pet, where, space });
  it('去朋友家、回家都播走出去走進來，說對應的話', () => {
    expect(petStageMove(at('home'), at('dad'), 'play', '阿福')).toBe('去阿福家玩！');
    expect(petStageMove(at('dad', 'in'), at('home'), 'play')).toBe('回家囉');
  });
  it('同一個家換室內戶外說天氣的話；沒變、第一次、換看別隻不播', () => {
    expect(petStageMove(at('dad', 'out'), at('dad', 'in'), 'rain')).toBe(PET_STAY_LINES.rain.in);
    expect(petStageMove(at('home'), at('home'), 'play')).toBeNull();
    expect(petStageMove(null, at('home'), 'play')).toBeNull();
    expect(petStageMove(at('home', 'out', 'dad'), at('home', 'in'), 'rain')).toBeNull();
  });
});
