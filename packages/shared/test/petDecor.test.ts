import { PET_WALL_DECOR } from '../src';
import { describe, expect, it } from 'vitest';
import { checkPet, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, movePetProp, normalizePet, PET_ACC_COLOR_NAMES, PET_MOVABLE_PROPS, PET_PART_OPTIONS, PET_PROP_X_MAX, PET_PROP_X_MIN, PET_PROPS, type PetParts, type PetScene } from '../src/pet';
import { PET_ACC_ART, PET_ACC_ART_KEYS } from '../src/petAccArt';
import { PET_FAR_DY, PET_PROP_X, petAccColors, petPropsSvg, petPropX, petSideSvg, petSvg, type PetArtColors } from '../src/petArt';

// 測試用的假色（只看是否套用到正確的位置）
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const C: PetArtColors = {
  palettes: Array.from({ length: 10 }, (_, i) => [hex(i * 4 + 1), hex(i * 4 + 2), hex(i * 4 + 3), hex(i * 4 + 4)]),
  art: (() => { const m = new Map<string, string>(); return new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? (m.get(k) ?? (m.set(k, hex(0xa00000 + m.size)), m.get(k))) : undefined) }); })() as Record<string, string>,
};
const look = { full: 80, mood: 80, clean: 80, stage: 2 };
const name = '糰子';

describe('配件（自己設計顏色）', () => {
  it('新配件可選、依等級解鎖', () => {
    const accs = PET_PART_OPTIONS.acc.map((o) => o[0]);
    expect(accs).toEqual(expect.arrayContaining(['bell', 'glasses', 'beanie', 'crown', 'hairbow', 'bandana', 'headphones', 'straw', 'necktie', 'sunglasses', 'chefhat', 'halo']));
    expect(checkPet({ name, parts: { ...DEFAULT_PET_PARTS, acc: 'crown' }, scene: DEFAULT_PET_SCENE }, 6)).toMatch(/Lv.7/);
    expect(checkPet({ name, parts: { ...DEFAULT_PET_PARTS, acc: 'crown' }, scene: DEFAULT_PET_SCENE }, 7)).toBeNull();
  });
  it('配件顏色：範圍外的值擋下；正規化只保留有效值（0＝原色不存）', () => {
    const p = (accColor: number) => ({ ...DEFAULT_PET_PARTS, acc: 'scarf', accColor }) as PetParts;
    expect(checkPet({ name, parts: p(PET_ACC_COLOR_NAMES.length), scene: DEFAULT_PET_SCENE }, 9)).toBe('配件顏色不正確');
    expect(checkPet({ name, parts: p(1.5), scene: DEFAULT_PET_SCENE }, 9)).toBe('配件顏色不正確');
    expect(checkPet({ name, parts: p(3), scene: DEFAULT_PET_SCENE }, 9)).toBeNull();
    expect(normalizePet(p(3), undefined).parts.accColor).toBe(3);
    expect(normalizePet(p(0), undefined).parts.accColor).toBeUndefined();
    expect(normalizePet(p(99), undefined).parts.accColor).toBeUndefined();
  });
  it('原色依配件而定；選了顏色後正面、側面都換成同一色', () => {
    expect(petAccColors({ acc: 'hat' }, C)[0]).toBe(C.art.pet23);
    expect(petAccColors({ acc: 'scarf' }, C)[0]).toBe(C.art.pet20);
    expect(petAccColors({ acc: 'scarf', accColor: 4 }, C)[0]).toBe(C.art.pet12);
    for (const acc of ['scarf', 'bow', 'hat', 'beanie', 'crown', 'bell', 'glasses', 'hairbow', 'bandana', 'headphones', 'straw', 'necktie', 'sunglasses', 'halo'] as const) {
      const parts = { ...DEFAULT_PET_PARTS, acc, accColor: 4 } as PetParts;
      expect(petSvg(parts, look, 'f', 'open', C).svg, acc).toContain(C.art.pet12);
      expect(petSideSvg(parts, look, 's', C).svg, acc).toContain(C.art.pet12);
    }
  });
  it('第二批 50 個配件：都能選、名稱不重複、正面與側面都畫得出來', () => {
    expect(PET_ACC_ART_KEYS).toHaveLength(50);
    const opts = new Map<string, readonly [string, string, number]>(PET_PART_OPTIONS.acc.map((o) => [o[0], o]));
    expect(new Set(PET_PART_OPTIONS.acc.map((o) => o[1])).size).toBe(PET_PART_OPTIONS.acc.length);
    for (const acc of PET_ACC_ART_KEYS) {
      const o = opts.get(acc);
      expect(o, acc).toBeDefined();
      expect(o![2]).toBeGreaterThanOrEqual(1);
      expect(o![2]).toBeLessThanOrEqual(10);
      for (const habit of ['cat', 'dog', 'bird', 'deer'] as const) {
        const parts = { ...DEFAULT_PET_PARTS, habit, acc, accColor: PET_ACC_ART[acc].tint ? 4 : undefined } as PetParts;
        const none = { ...parts, acc: 'none' } as PetParts;
        const f = petSvg(parts, look, 'f', 'open', C).svg, s = petSideSvg(parts, look, 's', C).svg;
        // 狗的頸部配件會取代原本的紅項圈，所以只比較有沒有變
        expect(f, `${acc} ${habit} 正面`).not.toBe(petSvg(none, look, 'f', 'open', C).svg);
        expect(s, `${acc} ${habit} 側面`).not.toBe(petSideSvg(none, look, 's', C).svg);
        expect(f, acc).not.toMatch(/NaN|undefined/);
        expect(s, acc).not.toMatch(/NaN|undefined/);
        if (PET_ACC_ART[acc].tint) { expect(f, acc).toContain(C.art.pet12); expect(s, acc).toContain(C.art.pet12); }
      }
      expect(checkPet({ name, parts: { ...DEFAULT_PET_PARTS, acc } as PetParts, scene: DEFAULT_PET_SCENE }, o![2])).toBeNull();
      if (o![2] > 1) expect(checkPet({ name, parts: { ...DEFAULT_PET_PARTS, acc } as PetParts, scene: DEFAULT_PET_SCENE }, o![2] - 1)).toMatch(/Lv/);
    }
  });
  it('狗戴第二批頸部配件時不再畫紅項圈', () => {
    const dog = (acc: string) => petSvg({ ...DEFAULT_PET_PARTS, habit: 'dog', acc } as PetParts, look, 'f', 'open', C).svg;
    expect(dog('medal')).not.toContain(C.art.pet21 + '" stroke-width="1"/><circle cx="0"');
    expect(dog('none')).toContain(C.art.pet21);
  });
  it('沒戴配件時不畫配件色', () => {
    const svg = petSvg({ ...DEFAULT_PET_PARTS, acc: 'none', accColor: 4 } as PetParts, look, 'f', 'open', C).svg;
    expect(svg).not.toContain(C.art.pet12);
  });
});

describe('傢俱（自己佈置）', () => {
  it('新傢俱都有預設位置，且可以移動', () => {
    for (const p of PET_MOVABLE_PROPS) expect(PET_PROP_X[p], p).toBeTypeOf('number');
    expect(PET_PROPS.map((o) => o[0])).toEqual(expect.arrayContaining(['rug', 'toybox', 'cushion', 'sofa', 'cattree', 'fishtank', 'swing', 'shelf', 'balloons', 'tent', 'pool', 'piano', 'mailbox', 'bench', 'clock', 'hammock', 'telescope']));
  });
  it('左右移動一格 30，停在畫面邊界', () => {
    let s: PetScene = { ...DEFAULT_PET_SCENE };
    s = movePetProp(s, 'bed', 1);
    expect(petPropX(s, 'bed')).toBe(PET_PROP_X.bed + 30);
    for (let i = 0; i < 30; i++) s = movePetProp(s, 'bed', -1);
    expect(petPropX(s, 'bed')).toBe(PET_PROP_X_MIN);
    for (let i = 0; i < 30; i++) s = movePetProp(s, 'bed', 1);
    expect(petPropX(s, 'bed')).toBe(PET_PROP_X_MAX);
    expect(petPropX(s, 'bowl')).toBe(PET_PROP_X.bowl);
  });
  it('位置驗證：不可移動的擺設或超出範圍擋下；正規化丟掉無效的位置', () => {
    const sc = (layout: unknown) => ({ ...DEFAULT_PET_SCENE, layout }) as PetScene;
    expect(checkPet({ name, parts: DEFAULT_PET_PARTS, scene: sc({ bed: 140 }) }, 1)).toBeNull();
    expect(checkPet({ name, parts: DEFAULT_PET_PARTS, scene: sc({ ball: 140 }) }, 1)).toBe('擺設位置不正確');
    expect(checkPet({ name, parts: DEFAULT_PET_PARTS, scene: sc({ bed: 999 }) }, 1)).toBe('擺設位置不正確');
    expect(checkPet({ name, parts: DEFAULT_PET_PARTS, scene: sc([]) }, 1)).toBe('擺設位置不正確');
    expect(normalizePet(undefined, sc({ bed: 140, ball: 10, bowl: 'x', sofa: 1000 })).scene.layout).toEqual({ bed: 140 });
    expect(normalizePet(undefined, sc({ ball: 10 })).scene.layout).toBeUndefined();
  });
  it('擺設畫在自訂的位置', () => {
    const svg = petPropsSvg({ ...DEFAULT_PET_SCENE, props: ['bed', 'sofa'], layout: { bed: 290 } }, look, 'day', 200, 'tennis', C);
    expect(svg).toContain('translate(290,252)');
    expect(svg).toContain(`translate(${PET_PROP_X.sofa},${250 + PET_FAR_DY})`); // 傢俱在遠景
  });
});

describe('傢俱細節', () => {
  it('夜晚魚缸亮燈、路燈照亮地面；白天沒有', () => {
    const sc = { ...DEFAULT_PET_SCENE, props: ['fishtank', 'lamp'] } as PetScene;
    const night = petPropsSvg(sc, look, 'night', 200, 'tennis', C), day = petPropsSvg(sc, look, 'day', 200, 'tennis', C);
    expect(night.split(C.art.scene11).length).toBeGreaterThan(day.split(C.art.scene11).length + 1);
  });
  it('鞦韆擺動、魚缸冒泡用動畫 class（移除動畫時由舞台停掉）', () => {
    const svg = petPropsSvg({ ...DEFAULT_PET_SCENE, props: ['swing', 'fishtank'] } as PetScene, look, 'day', 200, 'tennis', C);
    expect(svg).toContain('class="sway"');
    expect(svg).toContain('class="bub"');
  });
  it('每個傢俱都畫得出來，且畫在自己的位置', () => {
    for (const p of PET_MOVABLE_PROPS) {
      if ((PET_WALL_DECOR as readonly string[]).includes(p)) continue; // 牆上裝飾畫在場景圖層（petPropArt.test）
      const svg = petPropsSvg({ ...DEFAULT_PET_SCENE, props: [p], layout: { [p]: 140 } } as PetScene, look, 'day', 200, 'tennis', C);
      expect(svg, p).toMatch(/translate\(140,\d+\)/);
    }
  });
});

describe('穿山甲的配件位置', () => {
  const pang = (acc: string) => ({ ...DEFAULT_PET_PARTS, habit: 'pangolin', ears: 'none', acc }) as PetParts;
  /** 頭頂配件的錨點 y（petAccFrontSvg 的 head 群組） */
  const hatY = (svg: string) => Number(/translate\(0,(-?[\d.]+)\) scale\(/.exec(svg)?.[1]);
  it('正面帽子戴在臉的上緣，不在鱗片隆起的最高點', () => {
    const p = petSvg(pang('beret'), look, 'pb', 'open', C);
    expect(hatY(p.svg)).toBeGreaterThan(p.meta.top + 20);
    expect(hatY(p.svg)).toBeLessThan(p.meta.fy);
  });
  it('正面披風圍住頭部往上揚起（畫在鱗片上、五官下），不往下蓋身體', () => {
    const svg = petSvg(pang('cape'), look, 'pc', 'open', C).svg;
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg.indexOf('fill-rule="evenodd"')).toBeLessThan(svg.indexOf('id="pceyes"'));
    expect(petSvg({ ...pang('cape'), habit: 'cat', ears: 'cat' } as PetParts, look, 'cc', 'open', C).svg).not.toContain('fill-rule="evenodd"');
  });
  it('側面脖子配件轉到後頸，墜飾不跟著轉', () => {
    for (const acc of ['medal', 'necktie', 'bell']) expect(petSideSvg(pang(acc), look, 's' + acc, C).svg).toMatch(/rotate\(55,/);
    expect(petSideSvg({ ...pang('medal'), habit: 'cat', ears: 'cat' } as PetParts, look, 'sc', C).svg).not.toMatch(/rotate\(55,/);
  });
});
