import { describe, expect, it } from 'vitest';
import { applyPetPreset, checkPet, isPetSceneUnlocked, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, normalizePet, petExp, petFavoriteFood, petGrade, petLevel, petMoodLine, petTeaser, petStatus, petTimeOfDay, weekStartOf, type PetChore } from '../src/pet';

describe('petStatus', () => {
  it('依公式推算三項狀態', () => {
    const s = petStatus({ inventory: { tracked: 10, low: 5, expired: 1 }, plans: { weekTotal: 4, weekDone: 3, overdue: 2, dueSoon: 1 } });
    expect(s.full).toBe(62); // 100 - 30 - 8
    expect(s.mood).toBe(75);
    expect(s.clean).toBe(65);
    expect(s.grade).toBe(2) // 平均 67.3;
  });
  it('本週沒有項目時心情 70；下限 0', () => {
    const s = petStatus({ inventory: { tracked: 1, low: 1, expired: 20 }, plans: { weekTotal: 0, weekDone: 0, overdue: 10, dueSoon: 0 } });
    expect(s.mood).toBe(70);
    expect(s.full).toBe(0);
    expect(s.clean).toBe(0);
    expect(s.grade).toBe(0);
  });
  it('模組停用時為 null，以中性值分級', () => {
    const s = petStatus({ inventory: null, plans: null });
    expect([s.full, s.mood, s.clean]).toEqual([null, null, null]);
    expect(s.grade).toBe(2);
    expect(petGrade({ full: 0, mood: 34, clean: 70 })).toBe(1);
  });
});

describe('petExp', () => {
  const today = '2026-12-05'; // 週六
  it('協作：每位參與者都得全額；同 key 同天同類只算一次', () => {
    const chores: PetChore[] = [
      { kind: 'todo', date: today, members: ['a', 'b'], key: 't1' },
      { kind: 'todo', date: today, members: ['a'], key: 't1' },
      { kind: 'stock', date: today, members: ['b'], key: 'i1' },
    ];
    expect(petExp(chores, 'a', [], today).total).toBe(21); // 20 × 1.05
    expect(petExp(chores, 'b', [], today).total).toBe(32); // 30 × 1.05 = 31.5
  });
  it('連續天數加成與每天上限', () => {
    const chores: PetChore[] = [
      { kind: 'todo', date: '2026-12-03', members: ['a'], key: 'x' },
      { kind: 'todo', date: '2026-12-04', members: ['a'], key: 'x' },
      ...Array.from({ length: 15 }, (_, i) => ({ kind: 'todo' as const, date: today, members: ['a'], key: `k${i}` })),
    ];
    const r = petExp(chores, 'a', [], today);
    expect(r.streak).toBe(3);
    expect(r.total).toBe(21 + 22 + 200);
    expect(r.weekCount).toBe(17);
  });
  it('斷掉的連續天數為 0；未來日期不算', () => {
    const r = petExp([{ kind: 'reply', date: '2026-12-01', members: ['a'], key: 'p' }, { kind: 'todo', date: '2026-12-09', members: ['a'], key: 'f' }], 'a', [], today);
    expect(r.streak).toBe(0);
    expect(r.total).toBe(5);
  });
  it('全家完成率 ≥ 80% 的週每人 +50', () => {
    const r = petExp([], 'a', [{ start: '2026-11-23', total: 5, done: 4 }, { start: '2026-11-30', total: 5, done: 3 }, { start: '2026-12-07', total: 1, done: 1 }], today);
    expect(r.total).toBe(50);
  });
  it('weekStartOf 回傳週一', () => {
    expect(weekStartOf('2026-12-05')).toBe('2026-11-30');
    expect(weekStartOf('2026-11-30')).toBe('2026-11-30');
    expect(weekStartOf('2026-12-06')).toBe('2026-11-30');
  });
});

describe('petLevel', () => {
  it('升級需要 80 + 20 × 等級，並對應階段', () => {
    expect(petLevel(0)).toMatchObject({ level: 1, stage: 0, need: 100 });
    expect(petLevel(100)).toMatchObject({ level: 2, into: 0, need: 120 });
    expect(petLevel(100 + 120 + 140)).toMatchObject({ level: 4, stage: 1 });
    expect(petLevel(100 + 120 + 140 + 160 + 180)).toMatchObject({ level: 6, stage: 2 });
  });
});

describe('checkPet', () => {
  const ok = { name: '糰子', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE };
  it('預設值通過', () => expect(checkPet(ok, 1)).toBeNull());
  it('名字必填且最多 12 字', () => {
    expect(checkPet({ ...ok, name: ' ' }, 1)).toBe('請幫寵物取名字');
    expect(checkPet({ ...ok, name: '一二三四五六七八九十一二三' }, 1)).toBe('名字最多 12 個字');
  });
  it('未解鎖的選項與擺設不能選', () => {
    expect(checkPet({ ...ok, parts: { ...DEFAULT_PET_PARTS, acc: 'hat' } }, 2)).toContain('Lv.3');
    expect(checkPet({ ...ok, parts: { ...DEFAULT_PET_PARTS, acc: 'hat' } }, 3)).toBeNull();
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, props: ['lamp'] } }, 1)).toContain('Lv.4');
    // 新場景：海邊、森林 Lv.3、街景 Lv.5；室內（舊 window）、沙灘、紅磚 Lv.1
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, far: 'sea' } }, 2)).toBe('遠景「海邊」要 Lv.3 才能用');
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, far: 'forest' } }, 3)).toBeNull();
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, far: 'street' } }, 4)).toContain('Lv.5');
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, far: 'street' } }, 5)).toBeNull();
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, far: 'window', ground: 'brick' } }, 1)).toBeNull();
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, ground: 'sand' } }, 1)).toBeNull();
    expect(isPetSceneUnlocked('far', 'sea', 3)).toBe(true);
    expect(isPetSceneUnlocked('far', 'sea', 2)).toBe(false);
    expect(normalizePet(undefined, { far: 'window' } as never).scene.room?.ground).toBe('wood');
  });
  it('不存在的選項', () => {
    expect(checkPet({ ...ok, parts: { ...DEFAULT_PET_PARTS, ears: 'x' as never } }, 9)).toBe('耳朵的選項不正確');
    expect(checkPet({ ...ok, parts: { ...DEFAULT_PET_PARTS, color: 99 } }, 9)).toBe('顏色不正確');
    expect(checkPet({ ...ok, scene: { ...DEFAULT_PET_SCENE, weather: 'hail' as never } }, 9)).toBe('天氣的選項不正確');
  });
});

describe('其他', () => {
  it('套用預設外型：藍鵲用鳥嘴，翅膀是身形的一部分（不再套用小翅膀）', () => {
    const p = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'magpie' }, 1);
    expect(p.mouth).toBe('beak');
    expect(applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'magpie', extra: 'antenna' }, 3).extra).toBe('none');
  });
  it('套用預設外型：狗套用柴犬（白肚、捲尾、立耳）', () => {
    const p = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'dog', ears: 'bunny' }, 99);
    expect([p.pattern, p.tail, p.ears]).toEqual(['belly', 'curl', 'cat']);
  });
  it('normalizePet 補齊缺欄位與未知值', () => {
    const r = normalizePet({ ears: 'bunny', eyes: 'x' as never }, { props: ['bed', 'zzz' as never] });
    expect(r.parts.ears).toBe('bunny');
    expect(r.parts.eyes).toBe('round');
    expect(r.scene.props).toEqual(['bed']);
  });
  it('最愛食物固定由 id 推算', () => {
    expect(petFavoriteFood('m1')).toBe(petFavoriteFood('m1'));
  });
  it('依現在時間的時段（台北）', () => {
    expect(petTimeOfDay({ time: 'auto' }, new Date('2026-12-04T21:30:00Z'))).toBe('dawn'); // 台北 5:30
    expect(petTimeOfDay({ time: 'auto' }, new Date('2026-12-04T23:00:00Z'))).toBe('day'); // 台北 7:00
    expect(petTimeOfDay({ time: 'auto' }, new Date('2026-12-04T20:59:00Z'))).toBe('night'); // 台北 4:59
    expect(petTimeOfDay({ time: 'auto' }, new Date('2026-12-05T02:00:00Z'))).toBe('day');
    expect(petTimeOfDay({ time: 'auto' }, new Date('2026-12-05T09:00:00Z'))).toBe('dusk');
    expect(petTimeOfDay({ time: 'auto' }, new Date('2026-12-05T14:00:00Z'))).toBe('night');
    expect(petTimeOfDay({ time: 'night' })).toBe('night');
  });
});

describe('帶寵物散步', () => {
  const today = '2026-12-05';
  it('每 1,000 步 10 點，每天散步最多 30 點', async () => {
    const { petWalkExp, petExp: exp } = await import('../src/pet');
    expect(petWalkExp(999)).toBe(0);
    expect(petWalkExp(2500)).toBe(20);
    const walks: PetChore[] = [
      { kind: 'walk', date: today, members: ['a'], key: 'w1', exp: petWalkExp(2500) },
      { kind: 'walk', date: today, members: ['a'], key: 'w2', exp: petWalkExp(4000) },
    ];
    expect(exp(walks, 'a', [], today).total).toBe(32); // 30 × 1.05
    expect(exp(walks, 'a', [], today).week.walk).toBe(2);
  });
  it('驗證步數、時間、日期', async () => {
    const { checkPetWalk } = await import('../src/pet');
    expect(checkPetWalk({ steps: 3000, minutes: 20, date: today }, today)).toBeNull();
    expect(checkPetWalk({ steps: -1, minutes: 20, date: today }, today)).toBe('步數不正確');
    expect(checkPetWalk({ steps: 60000, minutes: 20, date: today }, today)).toBe('步數不正確');
    expect(checkPetWalk({ steps: 10, minutes: 0, date: today }, today)).toBe('散步至少要 1 分鐘');
    expect(checkPetWalk({ steps: 10, minutes: 5, date: '2026-12-06' }, today)).toBe('日期不正確');
  });
});

describe('寵物台詞不說原因（狀態由行為呈現）', () => {
  const st = (g: 0 | 1 | 2) => ({ full: 10, mood: 10, clean: 10, grade: g });
  it('今天頁與開場台詞不提採購、待辦、計劃', () => {
    for (const g of [0, 1, 2] as const) {
      expect(petTeaser(st(g))).not.toMatch(/採購|待辦|計劃/);
      expect(petMoodLine(st(g))).not.toMatch(/採購|待辦|計劃/);
    }
  });
});
