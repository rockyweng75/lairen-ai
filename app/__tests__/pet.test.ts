import { applyOp, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { familyPetStatus, petChores, petViews, taipeiDate } from '../src/data/pet';
import { areaModule, MODULE_ROUTE } from '../src/data/modules';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

// 2026-12-05 週六 10:00（台北）
const NOW = Date.parse('2026-12-05T10:00:00+08:00');
const TODAY = '2026-12-05';

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = NOW;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T, author = 'mom'): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const ev = { kind: 'Todo' as const, endDate: null, allDay: true, startTime: null, repeat: 'None' as const, remind: 'None' as const, assignees: [] as string[] };

function home(modules = ['inventory', 'plans', 'pet']) {
  const d = device();
  d.run({ label: '家', ops: [
    ...modules.map((k) => ({ entity: 'module', entityId: k, kind: 'create' as const, fields: { key: k, isEnabled: true } })),
    { entity: 'member', entityId: 'mom', kind: 'create', fields: { displayName: '媽媽', role: 'Admin' } },
    { entity: 'member', entityId: 'dad', kind: 'create', fields: { displayName: '爸爸', role: 'Member' } },
  ] } as Mutation);
  return d;
}
const pet = { name: '糰子', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE };

describe('電子寵物（issue 147）', () => {
  it('模組：/pet 路由屬於 pet 模組（停用或上鎖時擋）', () => {
    expect(MODULE_ROUTE.pet).toBe('/pet');
    expect(areaModule('pet')).toBe('pet');
  });

  it('領養：只能領養自己的寵物（id＝成員 id），驗證在 mutations', () => {
    const d = home();
    expect(mutations.savePet(d.s, null, pet, 1)).toBe('請先加入家庭');
    expect(mutations.savePet(d.s, 'stranger', pet, 1)).toBe('找不到你的成員資料');
    expect(mutations.savePet(d.s, 'mom', { ...pet, name: '' }, 1)).toBe('請幫寵物取名字');
    expect(mutations.savePet(d.s, 'mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, acc: 'hat' } }, 1)).toContain('Lv.3');
    const m = d.run(mutations.savePet(d.s, 'mom', pet, 1));
    expect(m.label).toBe('領養「糰子」');
    expect(m.ops[0]).toMatchObject({ entity: 'pet', entityId: 'mom', kind: 'create' });
    // 等級、經驗值、狀態都不存
    expect(Object.keys(m.ops[0].fields!)).toEqual(['name', 'parts', 'scene']);
    const views = petViews(d.s, TODAY);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ id: 'mom', memberName: '媽媽', name: '糰子', level: { level: 1, stage: 0 } });
  });

  it('修改只寫有變的欄位，可復原；沒變更時提示', () => {
    const d = home();
    d.run(mutations.savePet(d.s, 'mom', pet, 1));
    expect(mutations.savePet(d.s, 'mom', pet, 1)).toBe('沒有變更');
    const m = d.run(mutations.savePet(d.s, 'mom', { ...pet, name: '小芋' }, 1));
    expect(m.label).toBe('改名為「小芋」');
    expect(Object.keys(m.ops[0].fields!)).toEqual(['name']);
    const bg = d.run(mutations.savePet(d.s, 'mom', { ...pet, name: '小芋', scene: { ...DEFAULT_PET_SCENE, weather: 'rain' } }, 1));
    expect(bg.label).toBe('更換背景');
    d.run(mutations.undoPet('mom', { ...pet, name: '小芋' }));
    expect(petViews(d.s, TODAY)[0].scene.weather).toBe('sunny');
    d.run(mutations.undoPet('mom', null));
    expect(petViews(d.s, TODAY)).toHaveLength(0);
  });

  it('經驗值：一起完成待辦，負責人與完成的人都得全額；取消完成就收回', () => {
    const d = home();
    const e = d.run(mutations.savePlan(null, { ...ev, title: '倒垃圾', startDate: TODAY, assignees: ['dad'] }) as Mutation);
    const id = e.ids!.id;
    d.run(mutations.completeTodo(id, TODAY, 'mom'));
    const chores = petChores(d.s);
    expect(chores).toEqual([{ kind: 'todo', date: TODAY, members: ['mom', 'dad'], key: `${id}:${TODAY}` }]);
    d.run(mutations.savePet(d.s, 'mom', pet, 1));
    d.run(mutations.savePet(d.s, 'dad', { ...pet, name: '阿福' }, 1), 'dad');
    const v = petViews(d.s, TODAY);
    // 20 × 1.05 ＋ 本週全家完成率 100% 每人 +50
    expect(v.map((p) => p.exp.total)).toEqual([71, 71]);
    d.run(mutations.uncompleteTodo(id, TODAY));
    expect(petViews(d.s, TODAY).map((p) => p.exp.total)).toEqual([0, 0]);
  });

  it('狀態反映全家：庫存低、待辦逾期；模組停用或上鎖時那一項不算', () => {
    const d = home();
    d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: 4, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '包', expiryDate: null, locationId: null } }));
    d.run(mutations.createConsumable({ name: '洗衣精', baseUnit: '瓶', conversions: [], safetyStock: 1, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 3, unit: '瓶', expiryDate: null, locationId: null } }));
    d.run(mutations.savePlan(null, { ...ev, title: '繳電費', startDate: '2026-12-01' }) as Mutation);
    const s = familyPetStatus(d.s, TODAY);
    expect(s.full).toBe(70); // 100 − 60 × 1/2
    expect(s.clean).toBe(85); // 1 件逾期
    expect(s.mood).toBe(0); // 本週 1 件未完成
    const locked = familyPetStatus(d.s, TODAY, new Set(['inventory']));
    expect(locked.full).toBeNull();
    const off = familyPetStatus(home(['pet']).s, TODAY);
    expect([off.full, off.mood, off.clean, off.grade]).toEqual([null, null, null, 2]);
  });

  it('採購入庫只算採購，不重複算整理庫存；台北日期', () => {
    expect(taipeiDate('2026-12-04T17:00:00.000Z')).toBe('2026-12-05');
    const d = home();
    d.run(mutations.createConsumable({ name: '米', baseUnit: '包', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '包', expiryDate: null, locationId: null } }));
    expect(petChores(d.s).map((c) => c.kind)).toEqual(['stock']);
  });
});

describe('寵物舞台', () => {
  it('stageHtml.ts 與 petArt.ts、engine.js 同步（改完要執行 npm run gen:pet-stage -w app）', () => {
    const { execFileSync } = require('child_process') as typeof import('child_process');
    expect(() => execFileSync('node', [require('path').join(__dirname, '..', 'scripts', 'gen-pet-stage.js'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
  it('注入顏色與寵物資料，不留預留位置', () => {
    const { stageHtml } = require('../src/features/pet/stage') as typeof import('../src/features/pet/stage');
    const html = stageHtml({ petId: 'mom', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE, look: { full: 80, mood: 80, clean: 80 }, stage: 0, sound: true, skin: 0 });
    expect(html).not.toContain('__PET_');
    expect(html).toContain('"habit":"cat"');
    expect(html).toContain('"knead"');
  });
});
