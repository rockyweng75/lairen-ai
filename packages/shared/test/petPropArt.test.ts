import { describe, expect, it } from 'vitest';
import { checkPet, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, normalizePet, PET_BG_PROPS, PET_MOVABLE_PROPS, PET_PROPS, type PetScene } from '../src/pet';
import { PET_BG_DECOR, PET_BG_DECOR_OPTIONS, PET_FURNITURE, PET_FURNITURE_OPTIONS, petBgDecorShown, PET_WALL_DECOR } from '../src/petPropArt';
import { PET_PROP_X, petPropsSvg, petSceneLayers, petSceneSvg, type PetArtColors } from '../src/petArt';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const C: PetArtColors = {
  palettes: Array.from({ length: 10 }, (_, i) => [hex(i * 4 + 1), hex(i * 4 + 2), hex(i * 4 + 3), hex(i * 4 + 4)]),
  art: (() => { const m = new Map<string, string>(); return new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? (m.get(k) ?? (m.set(k, hex(0xa00000 + m.size * 7)), m.get(k))) : undefined) }); })() as PetArtColors['art'],
};
const look = { full: 80, clean: 80 };
const scene = (props: string[], far: PetScene['far'] = 'hill', more: Partial<PetScene> = {}) => ({ ...DEFAULT_PET_SCENE, far, props, ...more }) as PetScene;
const bgOf = (sc: PetScene) => petSceneSvg(sc, 'day', C).bg + petSceneSvg(sc, 'day', C).night;

describe('背景裝置 30 種、傢俱 30 種', () => {
  it('數量、名稱不重複、都有畫法', () => {
    expect(PET_BG_DECOR_OPTIONS).toHaveLength(30);
    expect(PET_FURNITURE_OPTIONS).toHaveLength(30);
    const ids = PET_PROPS.map((o) => o[0]), names = PET_PROPS.map((o) => o[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
    for (const [k, n] of PET_BG_DECOR_OPTIONS) expect(PET_BG_DECOR[k]?.name).toBe(n);
    for (const [k, n] of PET_FURNITURE_OPTIONS) expect(PET_FURNITURE[k]?.name).toBe(n);
  });
  it('傢俱可以左右移動、有預設位置；背景裝置位置固定（牆上裝飾例外）', () => {
    for (const [k] of PET_FURNITURE_OPTIONS) { expect(PET_MOVABLE_PROPS).toContain(k); expect(PET_PROP_X[k]).toBeGreaterThan(0); }
    for (const [k] of PET_BG_DECOR_OPTIONS) { expect(PET_BG_PROPS).toContain(k); expect(PET_MOVABLE_PROPS.includes(k), k).toBe((PET_WALL_DECOR as readonly string[]).includes(k)); }
  });
  it('牆上裝飾（掛畫、掛鐘、相框牆）可以移到玩家擺的位置', () => {
    for (const k of PET_WALL_DECOR) {
      expect(PET_PROP_X[k]).toBeGreaterThan(0);
      const at = (layout?: Record<string, number>) => { const s = petSceneLayers({ ...scene([k], 'window'), layout } as PetScene, 'day', C); return s.layers.mid; };
      expect(at({ [k]: 260 }), k).toContain(`translate(260,`);
      expect(at(), k).toContain(`translate(${PET_PROP_X[k]},`);
    }
  });
  it('依等級解鎖；正規化保留新擺設', () => {
    expect(checkPet({ name: '糰子', parts: DEFAULT_PET_PARTS, scene: scene(['trampoline']) }, 6)).toMatch(/Lv.7/);
    expect(checkPet({ name: '糰子', parts: DEFAULT_PET_PARTS, scene: scene(['trampoline']) }, 7)).toBeNull();
    expect(normalizePet(DEFAULT_PET_PARTS, scene(['windmill', 'doghouse', 'nope'])).scene.props).toEqual(['windmill', 'doghouse']);
  });
  it('每個背景裝置在看得到的場景（室外或室內）會畫出來，另一種場景不畫', () => {
    for (const [k] of PET_BG_DECOR_OPTIONS) {
      const where = PET_BG_DECOR[k].where;
      const far = where === 'in' ? 'window' : 'hill';
      const svg = bgOf(scene([k], far, { season: k === 'rainbow' ? 'summer' : 'spring' }));
      expect(svg, k).not.toBe(bgOf(scene([], far, { season: k === 'rainbow' ? 'summer' : 'spring' })));
      expect(svg, k).not.toMatch(/NaN|undefined/);
      if (where !== 'any') expect(bgOf(scene([k], where === 'in' ? 'hill' : 'window')), k).toBe(bgOf(scene([], where === 'in' ? 'hill' : 'window')));
    }
    expect(petBgDecorShown('bunting', true) && petBgDecorShown('bunting', false)).toBe(true);
  });
  it('季節、天氣、夜晚都畫得出來（冬天積雪、夜晚亮燈）', () => {
    const all = PET_BG_DECOR_OPTIONS.map((o) => o[0]);
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) for (const weather of ['sunny', 'snow', 'rain'] as const) {
      const svg = petSceneSvg(scene(all, 'hill', { season, weather }), 'night', C).bg;
      expect(svg).not.toMatch(/NaN|undefined/);
    }
  });
  it('每個傢俱都會畫出來，跟著擺放位置移動', () => {
    for (const [k] of PET_FURNITURE_OPTIONS) {
      const a = petPropsSvg(scene([k]), look, 'day', 262, 'tennis', C);
      expect(a, k).not.toBe(petPropsSvg(scene([]), look, 'day', 262, 'tennis', C));
      expect(a, k).not.toMatch(/NaN|undefined/);
      expect(petPropsSvg(scene([k], 'hill', { layout: { [k]: 77 } }), look, 'night', 262, 'tennis', C), k).toContain('translate(77,');
    }
  });
});
