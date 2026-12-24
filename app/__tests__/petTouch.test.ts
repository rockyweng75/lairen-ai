/**
 * 電子寵物手指互動（issue 156）：球的物理、放手速度、照顧紀錄完成才記。
 */
import { careDone, careStart } from '../src/modules/pet/components/careReact';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const phy = require('../pet-stage/physics.js') as {
  PET_BALL_R: number; PET_GROUND_Y: number;
  PET_BALL_PHY: Record<string, { e: number; mu: number; c: number; k: number; cr: number }>;
  PET_GROUND_PHY: Record<string, { e: number; cr: number }>;
  petBallStep(b: Ball, h: number, ph: object, gp: object, lo: number, hi: number): number;
  petThrowVelocity(trail: Array<{ x: number; y: number; t: number }>, away: number): { vx: number; vy: number };
};
interface Ball { bx: number; by: number; vx: number; vy: number; w: number; ang: number }

/** 丟出去一直跑到停（最多 20 秒）；回傳停下的位置、彈跳次數、最高點 */
function run(kind: string, ground: string, vx: number, vy: number, lo = -1e4, hi = 1e4) {
  const b: Ball = { bx: 0, by: 150, vx, vy, w: 0, ang: 0 };
  let bounces = 0, top = b.by, t = 0;
  const h = 1 / 240;
  for (; t < 20; t += h) {
    if (phy.petBallStep(b, h, phy.PET_BALL_PHY[kind], phy.PET_GROUND_PHY[ground], lo, hi) > 90) bounces++;
    top = Math.min(top, b.by);
    if (b.by >= phy.PET_GROUND_Y && b.vy === 0 && b.vx === 0) break;
  }
  return { ...b, bounces, top, t };
}

describe('球的物理', () => {
  it('會落地、彈跳變低，最後停在地上', () => {
    const r = run('tennis', 'wood', 200, -400);
    expect(r.by).toBe(phy.PET_GROUND_Y);
    expect(r.vx).toBe(0);
    expect(r.bounces).toBeGreaterThan(1);
    expect(r.t).toBeLessThan(20);
  });

  it('滾動時接觸點不滑：轉速＝速度÷半徑（順時針為正）', () => {
    const b: Ball = { bx: 0, by: phy.PET_GROUND_Y, vx: 150, vy: 0, w: 0, ang: 0 };
    for (let i = 0; i < 120; i++) phy.petBallStep(b, 1 / 240, phy.PET_BALL_PHY.soccer, phy.PET_GROUND_PHY.wood, -1e4, 1e4);
    expect(b.vx).toBeGreaterThan(0);
    expect(b.w).toBeCloseTo(b.vx / phy.PET_BALL_R, 3);
  });

  it('毛線球幾乎不彈、滾不遠；籃球最彈', () => {
    const yarn = run('yarn', 'wood', 200, -300), basket = run('basket', 'wood', 200, -300);
    expect(yarn.bounces).toBeLessThan(basket.bounces);
    expect(Math.abs(yarn.bx)).toBeLessThan(Math.abs(basket.bx));
  });

  it('沙灘球空氣阻力大：同樣力道丟得比網球近', () => {
    expect(run('beach', 'wood', 600, -300).bx).toBeLessThan(run('tennis', 'wood', 600, -300).bx);
  });

  it('草地比木地板吃彈跳、滾得近', () => {
    const grass = run('tennis', 'grass', 300, -300), wood = run('tennis', 'wood', 300, -300);
    expect(grass.bx).toBeLessThan(wood.bx);
    expect(grass.bounces).toBeLessThanOrEqual(wood.bounces);
  });

  it('撞到邊界會反彈、留在範圍內', () => {
    const r = run('tennis', 'wood', 800, -100, -50, 120);
    expect(r.bx).toBeGreaterThanOrEqual(-50);
    expect(r.bx).toBeLessThanOrEqual(120);
  });
});

describe('放手速度', () => {
  it('依最近的手指軌跡算速度，最快 900', () => {
    expect(phy.petThrowVelocity([{ x: 0, y: 0, t: 0 }, { x: 30, y: -40, t: 0.1 }], 1)).toEqual({ vx: 300, vy: -400 });
    const fast = phy.petThrowVelocity([{ x: 0, y: 0, t: 0 }, { x: 300, y: 0, t: 0.1 }], 1);
    expect(Math.hypot(fast.vx, fast.vy)).toBeCloseTo(900);
  });
  it('太慢（像直接放手）就往外輕輕拋', () => {
    expect(phy.petThrowVelocity([{ x: 0, y: 0, t: 0 }, { x: 1, y: 0, t: 0.1 }], -1)).toEqual({ vx: -70, vy: -60 });
  });
});

describe('照顧紀錄完成才記', () => {
  it('效果好：進入手指互動，記下食物等完成', () => {
    const r = careStart('feed', 'good', 'cat', 'fish', 'tennis');
    expect(r.cmd).toMatchObject({ type: 'interact', kind: 'feed', food: 'fish' });
    expect(r.pending).toEqual({ kind: 'feed', food: 'fish' });
    expect(careStart('ball', 'weak', 'dog', 'fish', 'yarn').pending).toEqual({ kind: 'ball', ball: 'yarn' });
  });
  it('沒效果或過量：直接播反應，不等手勢（立刻記）', () => {
    expect(careStart('feed', 'overdo', 'cat', 'fish', 'tennis')).toEqual({ cmd: { type: 'motion', name: 'rumble' }, pending: null });
    expect(careStart('ball', 'none', 'cat', 'fish', 'tennis').pending).toBeNull();
    expect(careStart('sleep', 'good', 'cat', 'fish', 'tennis').pending).toBeNull();
  });
  it('完成時：按鈕開始的用記下的內容；直接在舞台上摸頭也算照顧', () => {
    expect(careDone('feed', { kind: 'feed', food: 'apple' })).toEqual({ care: { kind: 'feed', food: 'apple' }, fromStage: false });
    expect(careDone('pat', null)).toEqual({ care: { kind: 'pat' }, fromStage: true });
    expect(careDone('tickle', { kind: 'feed', food: 'apple' })).toEqual({ care: { kind: 'tickle' }, fromStage: true });
  });
});

describe('地面物理涵蓋所有地面選項（#158）', () => {
  it('沙灘最不彈、滾不遠；紅磚接近木地板', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PET_SCENE_OPTIONS } = require('@home/shared') as { PET_SCENE_OPTIONS: { ground: ReadonlyArray<readonly [string, string, number]> } };
    for (const [g] of PET_SCENE_OPTIONS.ground) expect(phy.PET_GROUND_PHY[g]).toBeDefined();
    const sand = run('tennis', 'sand', 300, -200), brick = run('tennis', 'brick', 300, -200), wood = run('tennis', 'wood', 300, -200);
    expect(sand.bounces).toBeLessThan(brick.bounces);
    expect(Math.abs(sand.bx)).toBeLessThan(Math.abs(brick.bx));
    expect(Math.abs(brick.bx)).toBeLessThan(Math.abs(wood.bx) * 1.2);
  });
});

describe('球撿起來再丟（issue 174）', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const b = require('../pet-stage/physics.js') as {
    PET_BALL_IDLE_SEC: number;
    PET_BALL_DONE_SEC: number;
    petBallCanPick(g: object, x: number, y: number, habit: string): boolean;
    petBallPickUp(g: object, x: number, y: number, habit: string): boolean;
    petBallIdleEnd(g: object, t: number): boolean;
    petBallFirstCatch(g: object): boolean;
  };
  const rest = () => ({ ph: 'rest', bx: 200, by: 250, tr: 10, touch: false, vx: 5, vy: 0, w: 1, far: true, fin: 200 } as Record<string, unknown>);

  it('球在地上：按到球才撿得起來，撿起後回到手上、清掉上次的狀態', () => {
    const g = rest();
    expect(b.petBallPickUp(g, 300, 250, 'cat')).toBe(false);
    expect(g.ph).toBe('rest');
    expect(b.petBallPickUp(g, 215, 240, 'cat')).toBe(true);
    expect(g).toMatchObject({ ph: 'hold', vx: 0, vy: 0, w: 0, far: null, fin: null, tr: null, throws: 1 });
  });

  it('貓、抱球的動物正在玩可以拿走；狗叼著、跑去遠處叼的不能搶；飛行中不能抓', () => {
    const play = (o: object) => ({ ph: 'play', bx: 200, by: 250, far: false, ...o });
    expect(b.petBallCanPick(play({}), 200, 250, 'cat')).toBe(true);
    expect(b.petBallCanPick(play({}), 200, 250, 'rabbit')).toBe(true);
    expect(b.petBallCanPick(play({}), 200, 250, 'dog')).toBe(false);
    expect(b.petBallCanPick(play({ far: true }), 200, 250, 'cat')).toBe(false);
    expect(b.petBallCanPick({ ph: 'fly', bx: 200, by: 200 }, 200, 200, 'cat')).toBe(false);
  });

  it('球在地上 20 秒沒碰就結束；手指按著不算', () => {
    expect(b.PET_BALL_IDLE_SEC).toBe(20);
    const g = rest();
    expect(b.petBallIdleEnd(g, 29.9)).toBe(false);
    expect(b.petBallIdleEnd(g, 30)).toBe(true);
    expect(b.petBallIdleEnd({ ...g, touch: true }, 40)).toBe(false);
    expect(b.petBallIdleEnd({ ...g, ph: 'hold' }, 40)).toBe(false);
  });

  it('接到過球（做完）：叼回來放下 1.5 秒沒碰就結束', () => {
    expect(b.PET_BALL_DONE_SEC).toBe(1.5);
    const g: Record<string, unknown> = { ...rest(), caught: true };
    expect(b.petBallIdleEnd(g, (g.tr as number) + 1.4)).toBe(false);
    expect(b.petBallIdleEnd(g, (g.tr as number) + 1.5)).toBe(true);
    expect(b.petBallIdleEnd({ ...g, touch: true }, (g.tr as number) + 5)).toBe(false);
  });

  it('一次玩球不管丟幾次只回報一次（照顧紀錄只記一次）', () => {
    const g = rest();
    expect(b.petBallFirstCatch(g)).toBe(true);
    b.petBallPickUp(g, 200, 250, 'dog');
    expect(b.petBallFirstCatch(g)).toBe(false);
  });
});
