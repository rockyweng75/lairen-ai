import { applyOp, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { petMutations } from '../src/modules/pet/mutations';
import { familyPetStatus, petChores, petNagCandidates, petMemorials, petViews, petVitalsOf, petWalks, taipeiDate } from '../src/modules/pet/data';
import { AR_DEPTH_MAX, AR_DEPTH_MIN, AR_GROUND_MIN, AR_PHOTO_EYES, arAnchor, arGroundAnchor, arLost, arPetWidth, arShadow, arUpright, arWanderDelay, arWanderTarget, arAngles, arDepthScale, arFocal, arFoot, arPhotoEye, arPhotoRect, arSmoother, oneEuro, wrapAngle } from '../src/modules/pet/components/ar';
import { addPlace, normalizePlaces, placeCount, placeFromPoint, PET_PLACES_MAX } from '../src/modules/pet/components/places';
import { areaModule, moduleRoute } from '../src/data/modules';
import type { SyncState } from '../src/data/sync';

jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));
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
    expect(moduleRoute('pet')).toBe('/pet');
    expect(areaModule('pet')).toBe('pet');
  });

  it('領養：只能領養自己的寵物（id＝成員 id），驗證在 mutations', () => {
    const d = home();
    expect(petMutations.savePet(d.s, null, pet, 1)).toBe('請先加入家庭');
    expect(petMutations.savePet(d.s, 'stranger', pet, 1)).toBe('找不到你的成員資料');
    expect(petMutations.savePet(d.s, 'mom', { ...pet, name: '' }, 1)).toBe('請幫寵物取名字');
    expect(petMutations.savePet(d.s, 'mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, acc: 'hat' } }, 1)).toContain('Lv.3');
    const m = d.run(petMutations.savePet(d.s, 'mom', pet, 1));
    expect(m.label).toBe('領養「糰子」');
    expect(m.ops[0]).toMatchObject({ entity: 'pet', entityId: 'mom', kind: 'create' });
    // 等級、經驗值、狀態都不存；存領養時間（生理需求從這時開始算）
    expect(Object.keys(m.ops[0].fields!)).toEqual(['name', 'parts', 'scene', 'adoptedAt']);
    const views = petViews(d.s, TODAY);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ id: 'mom', memberName: '媽媽', name: '糰子', level: { level: 1, stage: 0 } });
  });

  it('領養後鎖定種類、名字、天生外型；只能換配件與背景，只寫有變的欄位，可復原', () => {
    const d = home();
    d.run(petMutations.savePet(d.s, 'mom', pet, 1));
    expect(petMutations.savePet(d.s, 'mom', pet, 1)).toBe('沒有變更');
    expect(petMutations.savePet(d.s, 'mom', { ...pet, name: '小芋' }, 1)).toBe('領養後不能改名字');
    expect(petMutations.savePet(d.s, 'mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, habit: 'dog' } }, 1)).toBe('領養後只能更換配件與背景');
    expect(petMutations.savePet(d.s, 'mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, color: 2 } }, 1)).toBe('領養後只能更換配件與背景');
    const acc = d.run(petMutations.savePet(d.s, 'mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, acc: 'none' } }, 1));
    expect(acc.label).toBe('更換「糰子」的配件');
    expect(Object.keys(acc.ops[0].fields!)).toEqual(['parts']);
    const bg = d.run(petMutations.savePet(d.s, 'mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, acc: 'none' }, scene: { ...DEFAULT_PET_SCENE, weather: 'rain' } }, 1));
    expect(bg.label).toBe('更換背景');
    d.run(petMutations.undoPet('mom', { ...pet, parts: { ...DEFAULT_PET_PARTS, acc: 'none' } }));
    expect(petViews(d.s, TODAY)[0].scene.weather).toBe('auto');
    d.run(petMutations.undoPet('mom', null));
    expect(petViews(d.s, TODAY)).toHaveLength(0);
  });

  it('照顧：任何家人都能照顧，只新增紀錄；效果由紀錄推算（過量有反效果）', () => {
    const d = home();
    const t0 = '2026-12-05T02:00:00.000Z';
    d.run(petMutations.savePet(d.s, 'mom', pet, 1, t0));
    expect(petMutations.carePet(d.s, null, 'mom', { kind: 'pat' }, null)).toBe('請先加入家庭');
    expect(petMutations.carePet(d.s, 'dad', 'nobody', { kind: 'pat' }, null)).toBe('找不到這隻寵物');
    expect(petMutations.carePet(d.s, 'dad', 'mom', { kind: 'feed' }, null)).toBe('請選擇食物');
    const later = (h: number) => new Date(Date.parse(t0) + h * 3600000).toISOString();
    const m = d.run(petMutations.carePet(d.s, 'dad', 'mom', { kind: 'feed', food: 'fish' }, { full: 30, mood: null, clean: null }, later(8)), 'dad');
    expect(m.ops[0]).toMatchObject({ entity: 'petCare', kind: 'create', fields: { petId: 'mom', kind: 'feed', food: 'fish', fam: { full: 30 } } });
    for (let i = 0; i < 3; i++) d.run(petMutations.carePet(d.s, 'mom', 'mom', { kind: 'feed', food: 'apple' }, null, later(8.1 + i * 0.01)));
    const v = petVitalsOf(d.s, 'mom', later(8.2))!;
    expect(v.effects[0]).toBe('weak');
    expect(v.effects).toContain('overdo');
  });

  it('沒人照顧會病倒、過世；過世後不能照顧，可以重新領養（舊的進紀念冊、可復原）', () => {
    const d = home();
    const t0 = '2026-12-01T02:00:00.000Z';
    d.run(petMutations.savePet(d.s, 'mom', pet, 1, t0));
    const late = '2026-12-06T02:00:00.000Z';
    expect(petVitalsOf(d.s, 'mom', late)!.phase).toBe('dead');
    expect(petMutations.carePet(d.s, 'mom', 'mom', { kind: 'pat' }, null, late)).toBe('「糰子」已經離開了');
    const re = d.run(petMutations.savePet(d.s, 'mom', { ...pet, name: '小芋', parts: { ...DEFAULT_PET_PARTS, habit: 'dog' } }, 1, late));
    expect(re.label).toBe('領養「小芋」');
    expect(petMemorials(d.s, 'mom')).toMatchObject([{ name: '糰子', days: 4 }]);
    expect(petVitalsOf(d.s, 'mom', late)!.phase).toBe('ok');
    d.run(petMutations.undoPet('mom', { ...pet, adoptedAt: t0 }, re.ids!.memorialId));
    expect(petMemorials(d.s, 'mom')).toHaveLength(0);
    expect(petVitalsOf(d.s, 'mom', late)!.phase).toBe('dead');
  });

  it('舊寵物（沒有領養時間）在第一次照顧前不會變化', () => {
    const d = home();
    d.run({ label: '舊', ops: [{ entity: 'pet', entityId: 'mom', kind: 'create', fields: { name: '舊糰子', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE } }] } as Mutation);
    expect(petVitalsOf(d.s, 'mom', '2027-06-01T00:00:00.000Z')).toMatchObject({ started: false, phase: 'ok' });
  });

  it('經驗值：一起完成待辦，負責人與完成的人都得全額；取消完成就收回', () => {
    const d = home();
    const e = d.run(mutations.savePlan(null, { ...ev, title: '倒垃圾', startDate: TODAY, assignees: ['dad'] }) as Mutation);
    const id = e.ids!.id;
    d.run(mutations.completeTodo(id, TODAY, 'mom'));
    const chores = petChores(d.s);
    expect(chores).toEqual([{ kind: 'todo', date: TODAY, members: ['mom', 'dad'], key: `${id}:${TODAY}` }]);
    d.run(petMutations.savePet(d.s, 'mom', pet, 1));
    d.run(petMutations.savePet(d.s, 'dad', { ...pet, name: '阿福' }, 1), 'dad');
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

  it('寵物提醒家事（issue 204）：3 天內到期、低於安全存量；物品模組上鎖或停用不提', () => {
    const d = home();
    const base = { conversions: [], defaultLocationId: null, tags: [] };
    d.run(mutations.createConsumable({ ...base, name: '牛奶', baseUnit: '瓶', safetyStock: null, trackExpiry: true, initial: { quantity: 1, unit: '瓶', expiryDate: '2026-12-07', locationId: null } }));
    d.run(mutations.createConsumable({ ...base, name: '蛋', baseUnit: '盒', safetyStock: null, trackExpiry: true, initial: { quantity: 1, unit: '盒', expiryDate: '2026-12-20', locationId: null } }));
    d.run(mutations.createConsumable({ ...base, name: '衛生紙', baseUnit: '包', safetyStock: 3, trackExpiry: false, initial: { quantity: 1, unit: '包', expiryDate: null, locationId: null } }));
    const c = petNagCandidates(d.s, TODAY);
    expect(c.map((x) => [x.kind, x.name, x.days])).toEqual([['expiry', '牛奶', 2], ['restock', '衛生紙', undefined]]);
    expect(petNagCandidates(d.s, TODAY, new Set(['inventory']))).toEqual([]);
    expect(petNagCandidates(home(['pet']).s, TODAY)).toEqual([]);
  });
});

describe('寵物舞台', () => {
  it('stageHtml.ts 與 petArt.ts、engine.js 同步（改完要執行 npm run gen:pet-stage -w app）', () => {
    const { execFileSync } = require('child_process') as typeof import('child_process');
    expect(() => execFileSync('node', [require('path').join(__dirname, '..', 'scripts', 'gen-pet-stage.js'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
  it('狀態的對應動作：除了普通與病倒，每種表情都有動作，舞台都做得出來，且會傳給舞台', () => {
    const { PET_FACES, PET_FACE_MOTIONS } = require('@home/shared') as typeof import('@home/shared');
    const engine = require('fs').readFileSync(require('path').resolve(__dirname, '../pet-stage/engine.js'), 'utf8') as string;
    for (const f of PET_FACES) {
      expect(PET_FACE_MOTIONS[f].length > 0).toBe(f !== 'ok' && f !== 'down');
      for (const [name] of PET_FACE_MOTIONS[f]) expect(engine).toContain(`case '${name}'`);
    }
    const { stageHtml } = require('../src/modules/pet/components/stage') as typeof import('../src/modules/pet/components/stage');
    expect(stageHtml({ petId: 'mom', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE, look: { full: 80, mood: 80, clean: 80 }, stage: 0, sound: true, skin: 0 })).toContain('"faceMotions"');
  });
  it('注入顏色與寵物資料，不留預留位置', () => {
    const { stageHtml } = require('../src/modules/pet/components/stage') as typeof import('../src/modules/pet/components/stage');
    const html = stageHtml({ petId: 'mom', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE, look: { full: 80, mood: 80, clean: 80 }, stage: 0, sound: true, skin: 0 });
    expect(html).not.toContain('__PET_');
    expect(html).toContain('"habit":"cat"');
    expect(html).toContain('"knead"');
  });
});

describe('帶寵物出門（issue 147）', () => {
  it('散步：要先領養，驗證在 mutations；只算本人，1000 步 10 點、每天最多 30 點，可刪除', () => {
    const d = home();
    expect(petMutations.recordPetWalk(d.s, 'mom', { steps: 3000, minutes: 20, date: TODAY }, TODAY)).toBe('先領養寵物才能帶出門');
    d.run(petMutations.savePet(d.s, 'mom', pet, 1));
    expect(petMutations.recordPetWalk(d.s, null, { steps: 3000, minutes: 20, date: TODAY }, TODAY)).toBe('請先加入家庭');
    expect(petMutations.recordPetWalk(d.s, 'mom', { steps: -1, minutes: 20, date: TODAY }, TODAY)).toBe('步數不正確');
    expect(petMutations.recordPetWalk(d.s, 'mom', { steps: 60000, minutes: 20, date: TODAY }, TODAY)).toBe('步數不正確');
    expect(petMutations.recordPetWalk(d.s, 'mom', { steps: 100, minutes: 20, date: '2026-12-06' }, TODAY)).toBe('日期不正確');
    const w = d.run(petMutations.recordPetWalk(d.s, 'mom', { steps: 2600, minutes: 18.4, date: TODAY }, TODAY));
    expect(w.label).toBe('散步 2,600 步');
    expect(petWalks(d.s)[0]).toMatchObject({ memberId: 'mom', steps: 2600, minutes: 18 });
    expect(petWalks(d.s)[0].meters).toBeUndefined();
    // issue 284 背景散步：記距離（公尺，選填）
    expect(petMutations.recordPetWalk(d.s, 'mom', { steps: 100, minutes: 5, date: TODAY, meters: 100001 }, TODAY)).toBe('距離不正確');
    const w2 = d.run(petMutations.recordPetWalk(d.s, 'mom', { steps: 1200, minutes: 12, date: TODAY, meters: 840.4 }, TODAY));
    expect(petWalks(d.s)[0]).toMatchObject({ steps: 1200, minutes: 12, meters: 840 });
    d.run(petMutations.deletePetWalk(w2.ids!.id));
    const walkExp = () => petChores(d.s).filter((c) => c.kind === 'walk' && c.members.includes('mom')).reduce((a, c) => a + (c.exp ?? 0), 0);
    expect(walkExp()).toBe(20);
    // 別人寫的散步紀錄不算（只信任作者本人）
    d.run({ label: 'x', ops: [{ entity: 'petWalk', entityId: 'fake', kind: 'create', fields: { memberId: 'mom', date: TODAY, steps: 9000, minutes: 60 } }] } as Mutation, 'dad');
    expect(walkExp()).toBe(20);
    d.run(petMutations.recordPetWalk(d.s, 'mom', { steps: 5000, minutes: 40, date: TODAY }, TODAY));
    const before = petViews(d.s, TODAY).find((p) => p.id === 'mom')!.exp.total;
    d.run(petMutations.recordPetWalk(d.s, 'mom', { steps: 5000, minutes: 40, date: TODAY }, TODAY));
    expect(petViews(d.s, TODAY).find((p) => p.id === 'mom')!.exp.total).toBe(before); // 已達每天上限
    d.run(petMutations.deletePetWalk(w.ids!.id));
    expect(petWalks(d.s).some((x) => x.id === w.ids!.id)).toBe(false);
  });

  it('地點紀念：只記鄉鎮區、同天同區合併、最多 100 筆、壞資料略過', () => {
    const p = placeFromPoint({ lat: 25.033, lon: 121.543 }, TODAY, 1200);
    expect(p).toEqual({ date: TODAY, county: '臺北市', district: '大安區', steps: 1200 });
    expect(Object.keys(p)).not.toContain('lat');
    let l = addPlace([], p);
    l = addPlace(l, { ...p, steps: 800 });
    expect(l).toHaveLength(1);
    expect(l[0].steps).toBe(1200);
    l = addPlace(l, { date: TODAY, county: '臺北市', district: '信義區' });
    expect(l[0].district).toBe('信義區');
    expect(placeCount(l)).toBe(2);
    expect(normalizePlaces([{ date: 'x', county: 'a', district: 'b' }, l[0], null])).toEqual([l[0]]);
    const many = Array.from({ length: 120 }, (_, i) => ({ date: TODAY, county: 'c', district: `d${i}` }));
    expect(many.reduce((a, x) => addPlace(a, x), [] as typeof l)).toHaveLength(PET_PLACES_MAX);
  });

  it('相機疊圖：手機直立朝北為水平；往右轉寵物往左、往上看寵物往下；照片座標換算', () => {
    const up = arAngles({ alpha: 0, beta: Math.PI / 2, gamma: 0 });
    expect(up.yaw).toBeCloseTo(0);
    expect(up.pitch).toBeCloseTo(0);
    const lookUp = arAngles({ alpha: 0, beta: Math.PI / 2 + 0.2, gamma: 0 });
    expect(lookUp.pitch).toBeCloseTo(0.2);
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2);
    const view = { w: 400, h: 700 }, f = arFocal(view), at = { yaw: 0, pitch: 0 };
    const world = arAnchor({ x: 250, y: 500 }, at, view, f);
    // 沒轉動時回到原點；往右轉寵物往左、往上看寵物往下
    expect(arFoot(world, at, view, f).x).toBeCloseTo(250);
    expect(arFoot(world, at, view, f).y).toBeCloseTo(500);
    expect(arFoot(world, { yaw: 0.1, pitch: 0 }, view, f).x).toBeLessThan(250);
    expect(arFoot(world, { yaw: 0, pitch: 0.1 }, view, f).y).toBeGreaterThan(500);
    // 跨過 ±180° 不會跳
    const w2 = arAnchor({ x: 200, y: 350 }, { yaw: Math.PI - 0.05, pitch: 0 }, view, f);
    expect(arFoot(w2, { yaw: -Math.PI + 0.05, pitch: 0 }, view, f).x).toBeCloseTo(200 - f * Math.tan(0.1));
    // 轉到背後：放到畫面外
    expect(arFoot(world, { yaw: Math.PI, pitch: 0 }, view, f).x).toBeLessThan(-view.w);
        // 預覽 400×600、照片 3000×4000（cover：寬度裁切）
    const r = arPhotoRect({ x: 100, y: 300, w: 200, h: 150 }, { w: 400, h: 600 }, { w: 3000, h: 4000 });
    expect(r.w).toBeCloseTo(200 / 0.15);
    expect(r.y).toBeCloseTo(2000);
  });

  it('相機疊圖：視角依預覽裁切推算；直立時水平視角比長邊窄', () => {
    const portrait = arFocal({ w: 300, h: 400 }); // 剛好 3:4，不裁切
    const hFov = 2 * Math.atan(150 / portrait);
    expect(hFov).toBeGreaterThan(0.75);
    expect(hFov).toBeLessThan(0.95);
    expect(2 * Math.atan(200 / portrait)).toBeCloseTo(1.15);
    // 預覽更細長（cover 裁掉左右）→ 焦距變大、水平視角更窄
    expect(arFocal({ w: 300, h: 650 })).toBeGreaterThan(portrait);
    expect(arFocal({ w: 400, h: 300 })).toBeCloseTo(arFocal({ w: 300, h: 400 }));
  });

  it('相機疊圖：遠近縮放，越接近水平越遠越小，有上下限', () => {
    expect(arDepthScale({ yaw: 0, pitch: -0.52 })).toBeCloseTo(1);
    expect(arDepthScale({ yaw: 0, pitch: -0.3 })).toBeLessThan(1);
    expect(arDepthScale({ yaw: 0, pitch: -0.8 })).toBeGreaterThan(1);
    expect(arDepthScale({ yaw: 0, pitch: 0.2 })).toBe(AR_DEPTH_MIN);
    expect(arDepthScale({ yaw: 0, pitch: -1.5 })).toBe(AR_DEPTH_MAX);
  });

  it('相機疊圖：只能站在地上、大小有上下限、腳底影子越遠越淡', () => {
    const view = { w: 300, h: 600 }, f = arFocal(view);
    const level = { yaw: 0, pitch: 0 };
    // 手機水平朝前：點畫面下半部是地面，點上半部（天空）改放到地平線下一點
    expect(arGroundAnchor({ x: 150, y: 500 }, level, view, f)).toMatchObject({ clamped: false });
    const sky = arGroundAnchor({ x: 200, y: 100 }, level, view, f);
    expect(sky.clamped).toBe(true);
    expect(sky.world.pitch).toBe(-AR_GROUND_MIN);
    expect(sky.world.yaw).toBeCloseTo(arAnchor({ x: 200, y: 100 }, level, view, f).yaw);
    // 放在天空的點投影回畫面時，在畫面中線以下（地平線下）
    expect(arFoot(sky.world, level, view, f).y).toBeGreaterThan(view.h / 2);
    expect(arPetWidth(300, 1.05, 1.6)).toBeCloseTo(330);
    expect(arPetWidth(300, 0.55, 0.2)).toBeCloseTo(54);
    expect(arPetWidth(300, 0.8, 1)).toBeCloseTo(240);
    const near = arShadow({ x: 100, y: 200 }, 200, AR_DEPTH_MAX), far = arShadow({ x: 100, y: 200 }, 200, AR_DEPTH_MIN);
    expect(near).toMatchObject({ w: 90, x: 55, opacity: 0.3 });
    expect(near.y + near.h / 2).toBeCloseTo(200);
    expect(far.opacity).toBe(0.12);
  });

  it('相機疊圖：手機側傾時位置與寵物都對齊地平線', () => {
    // 手機前傾一點、再繞螢幕法線轉 θ（R＝R0·Rz(θ)），換回 W3C 角度
    const euler = (b0: number, th: number) => {
      const c = Math.cos, s = Math.sin;
      const R0 = [[1, 0, 0], [0, c(b0), -s(b0)], [0, s(b0), c(b0)]];
      const Rz = [[c(th), -s(th), 0], [s(th), c(th), 0], [0, 0, 1]];
      const R = R0.map((row) => [0, 1, 2].map((j) => row.reduce((n, v, k) => n + v * Rz[k][j], 0)));
      return { alpha: Math.atan2(-R[0][1], R[1][1]), beta: Math.asin(R[2][1]), gamma: Math.atan2(-R[2][0], R[2][2]) };
    };
    const flat = arAngles(euler(1.3, 0)), tilted = arAngles(euler(1.3, 0.3));
    expect(flat.roll).toBeCloseTo(0);
    expect(tilted.roll).toBeCloseTo(0.3);
    // 側傾不改鏡頭方向
    expect(tilted.yaw).toBeCloseTo(flat.yaw);
    expect(tilted.pitch).toBeCloseTo(flat.pitch);
    // 放下後再側傾：寵物沿地平線方向移動，畫面點與世界方向可以互換
    const view = { w: 300, h: 600 }, f = arFocal(view);
    const now = { yaw: 0, pitch: 0, roll: 0.4 };
    const w = arAnchor({ x: 220, y: 450 }, now, view, f);
    const p = arFoot(w, now, view, f);
    expect(p.x).toBeCloseTo(220);
    expect(p.y).toBeCloseTo(450);
    // 正前方偏下的點：世界的「上」偏向畫面右邊時，往下的方向偏到畫面左下
    const down = arFoot({ yaw: 0, pitch: -0.3 }, now, view, f);
    expect(down.x).toBeLessThan(150);
    expect(down.y).toBeGreaterThan(300);
    // 以腳底為軸轉正：轉完腳底仍在同一點
    const box = { w: 200, h: 150 }, foot = { x: 100, y: 300 }, r = 0.5;
    const up = arUpright(foot, box, r);
    const cx = up.x + box.w / 2, cy = up.y + box.h / 2, oy = 0.35 * box.h;
    expect(cx - oy * Math.sin(r)).toBeCloseTo(foot.x);
    expect(cy + oy * Math.cos(r)).toBeCloseTo(foot.y);
    expect(arUpright(foot, box, 0)).toMatchObject({ x: 0, y: 300 - 0.85 * 150, deg: 0 });
    // 找不到寵物的箭頭方向也跟著側傾
    const lost0 = arLost({ yaw: 1, pitch: 0 }, { yaw: 0, pitch: 0, roll: 0 }, view, f)!, lost1 = arLost({ yaw: 1, pitch: 0 }, { yaw: 0, pitch: 0, roll: 0.4 }, view, f)!;
    expect(lost1.angle - lost0.angle).toBeCloseTo(0.4);
  });

  it('相機疊圖：閒著自己走動只走一小段、只在地面上', () => {
    const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };
    const cur = { yaw: 3.1, pitch: -0.5 };
    const right = arWanderTarget(cur, seq(1, 0.9, 1));
    // 跨過 ±180° 走短的那一邊
    expect(right.yaw).toBeCloseTo(3.1 + 0.25 - 2 * Math.PI);
    expect(right.pitch).toBeCloseTo(-0.44);
    const left = arWanderTarget(cur, seq(0, 0.1, 0));
    expect(left.yaw).toBeCloseTo(3.1 - 0.08);
    expect(left.pitch).toBeCloseTo(-0.56);
    // 已經在地平線附近：不會走到天空
    expect(arWanderTarget({ yaw: 0, pitch: -0.07 }, seq(0.5, 0.5, 1)).pitch).toBeCloseTo(-(AR_GROUND_MIN + 0.02));
    expect(arWanderDelay(() => 0)).toBe(12);
    expect(arWanderDelay(() => 1)).toBe(25);
  });

  it('合照表情：自動跟著目前狀態，也可以自選', () => {
    expect(arPhotoEye('auto', 'happy')).toBe('happy');
    expect(arPhotoEye('auto', 'sleepy')).toBe('closed');
    expect(arPhotoEye('auto', 'down')).toBe('closed');
    expect(arPhotoEye('auto', 'hungry')).toBe('open');
    expect(arPhotoEye('love', 'hungry')).toBe('love');
    expect(AR_PHOTO_EYES[0][0]).toBe('auto');
  });

  it('相機疊圖：One-Euro 慢動作壓抖、快轉跟得上；yaw 跨 ±180° 連續', () => {
    const slow = oneEuro();
    let out = 0;
    for (let i = 0; i < 50; i++) out = slow.filter(i % 2 ? 0.01 : -0.01, i * 20);
    expect(Math.abs(out)).toBeLessThan(0.005);
    const fast = oneEuro();
    for (let i = 0; i <= 10; i++) out = fast.filter(i * 0.1, i * 20);
    expect(out).toBeGreaterThan(0.7);
    const s = arSmoother();
    s.next({ yaw: Math.PI - 0.01, pitch: 0 }, 0);
    const y = s.next({ yaw: -Math.PI + 0.01, pitch: 0 }, 20).yaw;
    expect(Math.abs(wrapAngle(y - Math.PI))).toBeLessThan(0.03);
  });
});

describe('帶出門：指定位置走過去（issue 174-B）', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ar = require('../src/modules/pet/components/ar') as typeof import('../src/modules/pet/components/ar');
  it('近的用走、遠一點用跑；時間依角距離，面向依左右', () => {
    const near = ar.arWalkPlan({ yaw: 0, pitch: -0.5 }, { yaw: 0.2, pitch: -0.5 }, true)!;
    expect(near).toMatchObject({ run: false, dir: 1 });
    expect(near.dur).toBeCloseTo(0.2 / ar.AR_WALK_SPEED, 5);
    const far = ar.arWalkPlan({ yaw: 0, pitch: -0.5 }, { yaw: -0.6, pitch: -0.5 }, true)!;
    expect(far).toMatchObject({ run: true, dir: -1 });
    expect(far.dur).toBeCloseTo(0.6 / ar.AR_RUN_SPEED, 5);
  });
  it('寵物不在畫面上、太遠或幾乎沒動：直接移過去（null）', () => {
    expect(ar.arWalkPlan({ yaw: 0, pitch: -0.5 }, { yaw: 0.2, pitch: -0.5 }, false)).toBeNull();
    expect(ar.arWalkPlan({ yaw: 0, pitch: -0.5 }, { yaw: 1.2, pitch: -0.5 }, true)).toBeNull();
    expect(ar.arWalkPlan({ yaw: 0, pitch: -0.5 }, { yaw: 0.005, pitch: -0.5 }, true)).toBeNull();
  });
  it('跨過 ±180° 走短的那一邊，途中連續', () => {
    const from = { yaw: 3.1, pitch: -0.4 }, to = { yaw: -3.1, pitch: -0.6 };
    const plan = ar.arWalkPlan(from, to, true)!;
    expect(plan.dir).toBe(1);
    expect(plan.dur).toBeLessThan(1);
    const mid = ar.arWalkAt(from, to, 0.5);
    expect(Math.abs(Math.abs(mid.yaw) - Math.PI)).toBeLessThan(1e-9);
    expect(mid.pitch).toBeCloseTo(-0.5, 9);
    expect(ar.arWalkAt(from, to, 1).yaw).toBeCloseTo(-3.1, 9);
    expect(ar.arWalkAt(from, to, 2)).toEqual(ar.arWalkAt(from, to, 1));
  });
  it('走的途中依遠近縮放：往遠處（俯角變小）越走越小', () => {
    const from = { yaw: 0, pitch: -0.6 }, to = { yaw: 0, pitch: -0.3 };
    const s = [0, 0.5, 1].map((u) => ar.arDepthScale(ar.arWalkAt(from, to, u)));
    expect(s[0]).toBeGreaterThan(s[1]);
    expect(s[1]).toBeGreaterThan(s[2]);
  });
  it('畫面內判斷', () => {
    expect(ar.arOnScreen({ x: 10, y: 10 }, { w: 100, h: 100 })).toBe(true);
    expect(ar.arOnScreen({ x: 300, y: 10 }, { w: 100, h: 100 })).toBe(false);
  });
});

describe('帶出門：找不到寵物時的邊緣箭頭', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ar = require('../src/modules/pet/components/ar') as typeof import('../src/modules/pet/components/ar');
  const view = { w: 400, h: 800 }, f = 500, now = { yaw: 0, pitch: -0.3 };
  it('在畫面內不顯示', () => {
    expect(ar.arLost({ yaw: 0.1, pitch: -0.5 }, now, view, f)).toBeNull();
  });
  it('在右邊：箭頭貼右緣、朝右', () => {
    const l = ar.arLost({ yaw: 0.8, pitch: -0.3 }, now, view, f)!;
    expect(l.where).toBe('右邊');
    expect(l.x).toBeCloseTo(400 - 36, 5);
    expect(Math.abs(l.angle)).toBeLessThan(0.1);
  });
  it('在左後方、右後方（跨 ±180°）', () => {
    expect(ar.arLost({ yaw: -2.8, pitch: -0.3 }, now, view, f)!.where).toBe('左後方');
    expect(ar.arLost({ yaw: 3.1, pitch: -0.3 }, { yaw: -2.9, pitch: -0.3 }, view, f)).toBeNull();
    const r = ar.arLost({ yaw: 2.8, pitch: -0.3 }, now, view, f)!;
    expect(r.where).toBe('右後方');
    expect(r.x).toBeGreaterThan(200);
  });
  it('抬頭往上看時寵物在腳邊：箭頭在下緣朝下', () => {
    const l = ar.arLost({ yaw: 0, pitch: -0.9 }, { yaw: 0, pitch: 0.4 }, view, f)!;
    expect(l.where).toBe('腳邊');
    expect(l.y).toBeCloseTo(800 - 36, 5);
    expect(l.angle).toBeCloseTo(Math.PI / 2, 5);
  });
  it('叫回來從箭頭那一側的畫面外跑進來', () => {
    const l = ar.arLost({ yaw: 0.8, pitch: -0.3 }, now, view, f)!;
    const p = ar.arRecallFrom(l, view);
    expect(p.x).toBeGreaterThan(400);
    expect(p.y).toBeGreaterThanOrEqual(800 * 0.6);
  });
});

describe('AR 丟球：丟到任一點、跑去叼回（issue 174-C）', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ar = require('../src/modules/pet/components/ar') as typeof import('../src/modules/pet/components/ar');
  it('拋物線從手上出發、落在點的位置，中途比兩端高', () => {
    const from = { x: 200, y: 900 }, to = { x: 300, y: 500 };
    expect(ar.arThrowAt(from, to, 0)).toEqual(from);
    expect(ar.arThrowAt(from, to, 1)).toEqual(to);
    expect(ar.arThrowAt(from, to, 2)).toEqual(to);
    const mid = ar.arThrowAt(from, to, 0.5);
    expect(mid.x).toBe(250);
    expect(mid.y).toBeLessThan(700 - 40);
  });
  it('去叼與跑回一律用跑，時間限制在 0.5～2.5 秒，面向依左右（跨 ±180° 也對）', () => {
    const near = ar.arFetchLeg({ yaw: 0, pitch: -0.5 }, { yaw: 0.001, pitch: -0.5 });
    expect(near).toMatchObject({ run: true, dur: 0.5, dir: 1 });
    const far = ar.arFetchLeg({ yaw: 0, pitch: -0.5 }, { yaw: -3, pitch: -0.5 });
    expect(far).toMatchObject({ run: true, dur: 2.5, dir: -1 });
    const wrap = ar.arFetchLeg({ yaw: Math.PI - 0.05, pitch: -0.5 }, { yaw: -Math.PI + 0.05, pitch: -0.5 });
    expect(wrap.dir).toBe(1);
    expect(wrap.dur).toBeLessThan(1);
  });
});

describe('擺設的取得途徑：小窩點數兌換', () => {
  it('點數夠才能兌換未解鎖的擺設；兌換後可以擺、可復原', () => {
    const d = home();
    expect(petMutations.buyPetProp(d.s, 'mom', 'sofa', 1, TODAY)).toBe('先領養寵物');
    d.run(petMutations.savePet(d.s, 'mom', pet, 1));
    const me = () => petViews(d.s, TODAY).find((p) => p.id === 'mom')!;
    expect(petMutations.buyPetProp(d.s, 'mom', 'sofa', 1, TODAY)).toMatch(/點數不夠/);
    // 散步 5 天累積經驗值（＝小窩點數）
    for (let i = 0; i < 5; i++) d.run(petMutations.recordPetWalk(d.s, 'mom', { steps: 3000, minutes: 20, date: `2026-12-0${i + 1}` }, TODAY));
    const pts = me().points;
    expect(pts).toBe(me().exp.total);
    expect(pts).toBeGreaterThanOrEqual(120);
    expect(petMutations.savePet(d.s, 'mom', { ...pet, scene: { ...DEFAULT_PET_SCENE, props: ['sofa'] } }, 1)).toMatch(/Lv.3/);
    const b = d.run(petMutations.buyPetProp(d.s, 'mom', 'sofa', 1, TODAY));
    expect(b.label).toBe('兌換「沙發」');
    expect(me().owned).toEqual({ sofa: 120 });
    expect(me().points).toBe(pts - 120);
    expect(me().level.level).toBeGreaterThanOrEqual(1);
    expect(petMutations.buyPetProp(d.s, 'mom', 'sofa', 1, TODAY)).toBe('已經有「沙發」了');
    expect(petMutations.buyPetProp(d.s, 'dad', 'sofa', 1, TODAY)).toBe('先領養寵物');
    // 兌換過：等級不到也能擺
    d.run(petMutations.savePet(d.s, 'mom', { ...pet, scene: { ...DEFAULT_PET_SCENE, props: ['sofa'] } }, 1));
    expect(me().scene.props).toContain('sofa');
    // 復原兌換
    d.run(petMutations.undoBuy('mom', {}));
    expect(me().owned).toEqual({});
    expect(me().points).toBe(pts);
  });
});
