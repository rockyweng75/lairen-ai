import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPetPreset, checkPet, fixPetPattern, isPetPatternHidden, normalizePet, CAT_PATTERN_BREED, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, DOG_PATTERN_BREED, PET_BALLS, PET_COLOR_NAMES, PET_FOODS, PET_PART_OPTIONS, PET_PATTERN_BREED, PET_PROPS, PET_SCENE_OPTIONS, type PetParts, type PetScene } from '../src/pet';
import { petSideSvg, petBallSvg, petCardSvg, petDarken, petFoodSvg, petFxSvg, petHandSvg, petPropsSvg, petSceneSvg, petSceneLayers, petParallax, petSvg, petThumbSvg, petTurnSvg, petTurnHeadScale, PET_TURN_HEAD, PET_TURN_FRAMES, PET_EYE_MODES, PET_FAR_GROUND, PET_LAYERS, type PetArtColors } from '../src/petArt';

const tokens = JSON.parse(readFileSync(resolve(__dirname, '../../../design/tokens.json'), 'utf8'));
const C: PetArtColors = { palettes: tokens.pet.palettes.map((p: { value: string[] }) => p.value), art: tokens.pet.art };
const bad = (svg: string) => /undefined|NaN/.test(svg);
const look = { full: 80, mood: 80, clean: 80, stage: 2 };

describe('petArt', () => {
  it('炸毛是弓身：貓的側面圖有拱背毛邊身體與蓬起的尾巴', () => {
    for (const habit of ['cat', 'leopardcat'] as const) {
      const { svg } = petSideSvg({ ...DEFAULT_PET_PARTS, habit, tail: 'long' } as PetParts, look, 'q', C);
      expect(svg).toContain('id="qsba"');
      expect(svg).toContain('id="qstp"');
      expect(svg).not.toContain('id="qsp"');
    }
  });
  it('側面走路圖：每種習性、花紋、成長階段都畫得出來，腿可以擺動', () => {
    for (const [habit] of PET_PART_OPTIONS.habit) for (const [pattern] of PET_PART_OPTIONS.pattern) for (const stage of [0, 1, 2]) {
      const parts = { ...DEFAULT_PET_PARTS, habit, pattern } as PetParts;
      const { svg, meta } = petSideSvg(parts, { ...look, stage }, 'q', C);
      expect(bad(svg), `${habit}/${pattern}/${stage}`).toBe(false);
      expect(svg).toContain('id="qs0"');
      expect(svg).toContain('id="qs1"');
      expect(svg, '大腿＋小腿').toContain('id="qk0"');
      for (const m of ['open', 'happy', 'closed', 'wow', 'sad', 'fierce']) expect(svg, '眼睛表情').toContain(`id="qse_${m}"`);
      const bird = habit === 'bird' || habit === 'magpie' || habit === 'raptor';
      expect(svg.includes('id="qs3"'), habit).toBe(!bird);
      expect(meta.top).toBeLessThan(0);
    }
  });

  it('每種習性都有左右腳分組（舞台走路、跳躍時抬腳）', () => {
    for (const [habit] of PET_PART_OPTIONS.habit) {
      const { svg } = petSvg({ ...DEFAULT_PET_PARTS, habit } as PetParts, look, 'p', 'anim', C);
      expect(svg, habit).toContain('id="pfl"');
      expect(svg, habit).toContain('id="pfr"');
    }
  });

  it('色票數量與名稱一致', () => expect(C.palettes.length).toBe(PET_COLOR_NAMES.length));
  it('每個部位選項、顏色、階段、表情都畫得出來', () => {
    for (const [key, opts] of Object.entries(PET_PART_OPTIONS)) for (const [v] of opts) for (const stage of [0, 1, 2]) {
      const p = { ...DEFAULT_PET_PARTS, [key]: v } as PetParts;
      expect(bad(petSvg(p, { ...look, stage }, 'x', 'anim', C).svg), `${key}=${v}`).toBe(false);
    }
    for (let color = 0; color < PET_COLOR_NAMES.length; color++) expect(bad(petThumbSvg({ ...DEFAULT_PET_PARTS, color }, look, C))).toBe(false);
    for (const em of PET_EYE_MODES) expect(bad(petSvg(DEFAULT_PET_PARTS, { full: 10, mood: 10, clean: 10, stage: 0 }, 'x', em, C).svg)).toBe(false);
  });
  it('anim 模式輸出全部表情供舞台切換', () => {
    const { svg, meta } = petSvg(DEFAULT_PET_PARTS, look, 'p', 'anim', C);
    for (const em of PET_EYE_MODES) expect(svg).toContain(`id="pe_${em}"`);
    expect(meta.k).toBe(1);
  });
  it('狀態反映在外觀：髒污', () => {
    const sad = petSvg(DEFAULT_PET_PARTS, { full: 10, mood: 10, clean: 10, stage: 1 }, 'x', 'open', C).svg;
    const ok = petSvg(DEFAULT_PET_PARTS, look, 'x', 'open', C).svg;
    expect(sad).toContain(C.art[Object.keys(C.art).find((k) => C.art[k] === '#7d5d3f')!]);
    expect(ok).not.toContain('#7d5d3f');
  });
  it('細節：鼻子、台灣動物特徵（石虎額頭白紋、藍鵲紅嘴紅腳、獼猴粉紅臉、黑熊淺色口鼻）', () => {
    const draw = (x: Partial<PetParts>) => petSvg({ ...DEFAULT_PET_PARTS, ...x }, look, 'd', 'open', C).svg;
    expect(draw({ habit: 'twbear', ears: 'bear', pattern: 'vmark' })).toContain(C.art.pet26);
    expect(draw({ habit: 'macaque' })).toContain(C.art.pet25);
    expect(draw({ habit: 'magpie', mouth: 'beak' })).toContain(C.art.pet20);
    expect(draw({ habit: 'magpie', mouth: 'beak' })).not.toContain(C.art.pet16);
    const stripe = `stroke="${C.art.white}" stroke-width="3" stroke-linecap="round" opacity=".85"`;
    expect(draw({ habit: 'leopardcat', pattern: 'spots' })).toContain(stripe); // 石虎額頭白紋
    expect(draw({ habit: 'cat' })).not.toContain(stripe);
  });
  it('習性影響外形：穿山甲鱗甲鋸齒邊＋爪子、獼猴側耳＋粉紅手掌、梅花鹿沒選耳朵也有鹿耳（每種身體都畫得出來）', () => {
    for (const body of ['round', 'drop', 'square'] as const) for (const habit of ['pangolin', 'macaque', 'deer'] as const) for (const stage of [0, 1, 2]) {
      expect(bad(petSvg({ ...DEFAULT_PET_PARTS, habit, body, ears: 'none' }, { ...look, stage }, 'h', 'anim', C).svg), `${habit}-${body}`).toBe(false);
    }
    const n = (svg: string, needle: string) => svg.split(needle).length - 1;
    const pang = petSvg({ ...DEFAULT_PET_PARTS, habit: 'pangolin' }, look, 'h', 'open', C).svg;
    expect(n(pang, 'rotate(')).toBeGreaterThan(8);
    expect(pang).toContain(C.art.pet6);
    const mac = petSvg({ ...DEFAULT_PET_PARTS, habit: 'macaque', ears: 'bear' }, look, 'h', 'open', C).svg;
    expect(n(mac, C.art.pet25)).toBeGreaterThan(3);
    const deer = petSvg({ ...DEFAULT_PET_PARTS, habit: 'deer', ears: 'none' }, look, 'h', 'open', C).svg;
    expect(deer).toContain('rx="17" ry="8.5"'); // 鹿耳（白肚＝白尾鹿的大耳）
  });
  it('身形依習性：每種外框都不同；梅花鹿最高（有脖子）、倉鼠最矮；體型選項只微調胖瘦', () => {
    const outline = (habit: PetParts['habit'], body: PetParts['body'] = 'round') => petSvg({ ...DEFAULT_PET_PARTS, habit, body }, look, 'b', 'open', C);
    const paths = PET_PART_OPTIONS.habit.map(([h]) => outline(h).svg.match(/<clipPath id="bc"><path d="([^"]+)"/)![1]);
    expect(new Set(paths).size).toBe(paths.length); // 家貓頭型（寬頭、兩頰蓬毛）與石虎不同
    expect(outline('deer').meta.top).toBeLessThan(outline('cat').meta.top);
    expect(outline('hamster').meta.top).toBeGreaterThan(outline('cat').meta.top);
    expect(outline('cat', 'drop').meta.hw).toBeLessThan(outline('cat').meta.hw);
    expect(outline('cat', 'square').meta.hw).toBeGreaterThan(outline('cat').meta.hw);
  });
  it('鳥與藍鵲：細腳站著、收起的翅膀（揮動用同一組 id）、藍鵲長尾黑帶白尖', () => {
    const mag = petSvg({ ...DEFAULT_PET_PARTS, habit: 'magpie', extra: 'wings', tail: 'long' }, look, 'm', 'anim', C).svg;
    expect(mag).toContain('id="mal"');
    expect(mag).not.toContain('id="mwl"'); // 不再畫背後的小翅膀
    expect(mag).toContain(C.art.pet20); // 紅腳
    expect(mag).not.toContain('<ellipse cx="-22" cy="-3"'); // 不是一般的橢圓腳
  });
  it('狗：耳朵依選項變立耳／垂耳／折耳、前腳站立、項圈（圍巾或領結時不畫）', () => {
    const dog = (x: Partial<PetParts>) => petSvg({ ...DEFAULT_PET_PARTS, habit: 'dog', ...x }, look, 'g', 'anim', C).svg;
    const ears = ['cat', 'bunny', 'bear'].map((e) => dog({ ears: e as PetParts['ears'] }));
    expect(new Set(ears).size).toBe(3);
    for (const e of ears) expect(bad(e)).toBe(false);
    expect(dog({ acc: 'none' })).toContain(C.art.pet23); // 項圈吊牌
    expect(dog({ acc: 'scarf' })).not.toContain(`r="4.5" fill="${C.art.pet23}"`);
    expect(dog({})).toContain('id="gal"');
  });
  it('狗：前腳從項圈下方開始；花紋對應名犬特徵', () => {
    const look2 = { ...look, stage: 2 as const };
    const dog = (x: Partial<PetParts>) => petSvg({ ...DEFAULT_PET_PARTS, habit: 'dog', acc: 'none', ...x }, look2, 'g', 'open', C).svg;
    const svg = dog({});
    const legY = Number(svg.match(/translate\([-\d.]+,([-\d.]+)\)"><g id="gal"/)![1]);
    const tagY = Number(svg.match(/cy="([-\d.]+)" r="4.5" fill="[^"]+" stroke/)![1]);
    expect(legY).toBeGreaterThan(tagY - 10); // 腳頂藏在項圈帶後面，不會高過項圈
    const breeds = PET_PART_OPTIONS.pattern.map(([v]) => dog({ pattern: v }));
    expect(new Set(breeds).size).toBe(breeds.length);
    for (const b of breeds) expect(bad(b)).toBe(false);
    const dal = dog({ pattern: 'spots' });
    expect(dal).toContain(`fill="${C.art.white}" opacity=".94"`); // 大麥町白底
    expect(dal.match(/<ellipse [^<>]*transform="rotate/g)!.length).toBeGreaterThan(20); // 大小不一的斑點
    const poodle = dog({ pattern: 'scales', ears: 'cat' });
    expect(poodle.match(/rx="12" ry="16"/g)?.length).toBe(2); // 泰迪熊剪：不論耳朵選項都是圓垂耳
    expect(poodle).toMatch(/<ellipse cx="0" cy="[-\d.]+" rx="[\d.]+" ry="[\d.]+" fill="url\(#gg\)"/); // 圓頭畫在身體前面
    expect(DOG_PATTERN_BREED.belly).toBe('柴犬');
    expect(DOG_PATTERN_BREED.solid).toBe('拉不拉多');
    expect(DOG_PATTERN_BREED.feather).toBe('黃金獵犬');
    expect(dog({ pattern: 'solid', ears: 'cat' })).toContain('M0,-10Q20,-12 31,-27'); // 拉不拉多：水獺尾，耳朵一律垂耳
    const bodyLen = (x: string) => x.match(/<g fill="url\(#gg\)"[^<>]*><path d="([^"]+)"/)![1].length;
    expect(bodyLen(dog({ pattern: 'feather' }))).toBeGreaterThan(bodyLen(dog({ pattern: 'belly' })) * 1.5); // 黃金獵犬：長毛長在外框上（不是外疊）
    expect(dog({ pattern: 'feather', mouth: 'smile' })).toContain(`fill="${C.art.pet15}"/><path d="M0,`); // 黃金獵犬招牌笑臉（吐舌）
    const legOf = (x: string) => Number(x.match(/translate\([-\d.]+,([-\d.]+)\)"><g id="gal"/)![1]);
    expect(legOf(dog({ pattern: 'stripes' }))).toBeLessThan(legOf(dog({ pattern: 'belly' })) - 10); // 台灣犬：修長獵犬，腿比較長
    expect(dog({ pattern: 'stripes' }).split('stroke-linejoin="round" opacity').length).toBeGreaterThan(40); // 台灣犬：密集斷續虎斑
    expect(dog({ pattern: 'stripes' })).toContain('M0,0C20,-3 29,-20 23,-36'); // 台灣犬：鐮刀尾（與側面一致）
    expect(dog({ pattern: 'vmark' })).toContain(`fill="${C.palettes[3][1]}"`); // 哈士奇藍眼
    expect(dog({ pattern: 'belly' })).not.toContain(`fill="${C.palettes[3][1]}"`);
  });
  it('貓：花紋對應品種，每種外觀都不同', () => {
    const cat = (x: Partial<PetParts>) => petSvg({ ...DEFAULT_PET_PARTS, acc: 'none', fur: 'smooth', ...x }, { ...look, stage: 2 }, 'g', 'open', C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => cat({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const b of all) expect(bad(b)).toBe(false);
    expect(CAT_PATTERN_BREED.belly).toBe('賓士貓');
    expect(CAT_PATTERN_BREED.vmark).toBe('暹羅');
    expect(CAT_PATTERN_BREED.feather).toBe('布偶貓');
    expect(cat({ pattern: 'feather' })).toContain(`fill="${C.art.pet13}"`); // 布偶貓：藍眼
    const pal = C.palettes[DEFAULT_PET_PARTS.color], dark = petDarken(pal[0], 0.5);
    expect(cat({ pattern: 'vmark' })).toContain(`fill="${dark}"`); // 暹羅：耳朵、臉、腳、尾巴深色
    expect(cat({ pattern: 'belly' }).match(new RegExp(`rx="12.5" ry="7" fill="${C.art.white}"`, 'g'))?.length).toBe(2); // 賓士：白襪（後腳）
    expect(cat({ pattern: 'belly' }).match(new RegExp(`rx="8.6" ry="5.4" fill="${C.art.white}"`, 'g'))?.length).toBe(2); // 賓士：白襪（前腳）
    const bodyLen = (x: string) => x.match(/<g fill="url\(#gg\)"[^<>]*><path d="([^"]+)"/)![1].length;
    expect(bodyLen(cat({ pattern: 'feather' }))).toBeGreaterThan(bodyLen(cat({ pattern: 'belly' })) * 1.5); // 布偶貓：長毛長在外框上
  });
  it('兔：花紋對應品種，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'rabbit', acc: 'none', fur: 'smooth' }, 99);
    expect(base.ears).toBe('bunny');
    expect(base.tail).toBe('puff');
    const rab = (x: Partial<PetParts>) => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', 'open', C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => rab({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const b of all) expect(bad(b)).toBe(false);
    expect(PET_PATTERN_BREED.rabbit?.belly).toBe('荷蘭兔');
    expect(PET_PATTERN_BREED.rabbit?.feather).toBe('獅子兔');
    expect(PET_PATTERN_BREED.cat).toBe(CAT_PATTERN_BREED);
    expect(rab({ pattern: 'vmark' })).toContain(`fill="${C.art.pet9}"`); // 喜馬拉雅兔：紅眼
    const lop = rab({ ears: 'lop' });
    expect(lop).not.toBe(rab({}));
    expect(bad(lop)).toBe(false);
    for (const h of PET_PART_OPTIONS.habit) expect(bad(petSvg({ ...DEFAULT_PET_PARTS, habit: h[0], ears: 'lop' }, { ...look, stage: 2 }, 'g', 'open', C).svg)).toBe(false); // 每種習性都能選垂耳
    expect(rab({ pattern: 'solid' })).toContain('H2.8V'); // 門牙
    expect(rab({ pattern: 'solid' }).length).toBeLessThan(rab({ pattern: 'feather' }).length); // 獅子兔：多一圈鬃毛
  });
  it('倉鼠：花紋對應品種，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'hamster', acc: 'none', fur: 'smooth' }, 99);
    expect(base.ears).toBe('bear');
    const ham = (x: Partial<PetParts>) => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', 'open', C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => ham({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const b of all) expect(bad(b)).toBe(false);
    expect(PET_PATTERN_BREED.hamster?.belly).toBe('黃金鼠');
    expect(PET_PATTERN_BREED.hamster?.scales).toBe('熊貓鼠');
    expect(ham({ pattern: 'solid' })).toContain(`fill="${C.art.pet25}"`); // 粉紅腳掌
    expect(ham({ pattern: 'solid' })).toContain('H2.8V'); // 門牙
    const bodyLen = (x: string) => x.match(/<g fill="url\(#gg\)"[^<>]*><path d="([^"]+)"/)![1].length;
    expect(bodyLen(ham({ pattern: 'feather' }))).toBeGreaterThan(bodyLen(ham({ pattern: 'solid' })) * 1.3); // 長毛鼠：長毛長在外框上
  });
  it('鳥：花紋對應品種，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'bird', acc: 'none', fur: 'smooth' }, 99);
    expect(base.mouth).toBe('beak');
    expect(base.ears).toBe('none');
    const bird = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', em, C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => bird({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(bird({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.bird?.belly).toBe('文鳥');
    expect(PET_PATTERN_BREED.bird?.stripes).toBe('虎皮鸚鵡');
    expect(bird({ pattern: 'belly' })).toContain(`fill="${C.art.pet9}"`); // 文鳥：紅嘴
    expect(bird({ pattern: 'stripes' })).toContain(`fill="${C.art.pet13}"`); // 虎皮：藍色蠟膜
    expect(PET_PATTERN_BREED.bird?.none).toBe('米克斯');
    expect(bird({ pattern: 'solid' }).length).toBeLessThan(bird({ pattern: 'feather' }).length); // 鳳頭：多冠羽
  });
  it('猛禽：鷹類與貓頭鷹，花紋對應品種且外形不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'raptor', acc: 'none', fur: 'smooth' }, 99);
    expect(base.mouth).toBe('beak');
    expect(base.pattern).toBe('spots'); // 預設領角鴞
    const rap = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', em, C);
    const all = PET_PART_OPTIONS.pattern.map(([v]) => rap({ pattern: v }).svg);
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(rap({ pattern: v[0] }, 'anim').svg)).toBe(false);
    expect(PET_PATTERN_BREED.raptor?.belly).toBe('大冠鷲');
    expect(PET_PATTERN_BREED.raptor?.spots).toBe('領角鴞');
    expect(rap({ pattern: 'vmark' }).meta.top).toBeLessThan(rap({ pattern: 'scales' }).meta.top - 10); // 鷹比貓頭鷹高
    expect(rap({ pattern: 'scales' }).meta.hw).toBeGreaterThan(0);
  });
  it('熊：花紋對應種類，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'twbear', acc: 'none', fur: 'smooth' }, 99);
    expect(base.pattern).toBe('vmark'); // 預設台灣黑熊
    const bear = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', em, C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => bear({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(bear({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.twbear?.vmark).toBe('台灣黑熊');
    expect(PET_PATTERN_BREED.twbear?.spots).toBe('貓熊');
    expect(bear({ pattern: 'vmark' })).toContain(`fill="${C.art.pet6}"`); // 月牙
    expect(bear({ pattern: 'stripes' }).length).toBeGreaterThan(bear({ pattern: 'solid' }).length); // 小熊貓：環紋尾巴與臉部白斑
  });
  it('貓科：花紋對應種類，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'leopardcat', acc: 'none', fur: 'smooth' }, 99);
    expect(base.pattern).toBe('spots'); // 預設石虎
    const wcat = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', em, C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => wcat({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(wcat({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.leopardcat?.spots).toBe('石虎');
    expect(PET_PATTERN_BREED.leopardcat?.none).toBe('雲豹');
    expect(wcat({ pattern: 'stripes' })).toContain(`fill="${C.art.ink}" opacity=".88"`); // 老虎：黑色條紋
    expect(wcat({ pattern: 'feather' }).length).toBeGreaterThan(wcat({ pattern: 'solid' }).length); // 獅子：鬃毛
  });
  it('穿山甲：花紋對應種類，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'pangolin', acc: 'none', fur: 'smooth' }, 99);
    expect(base.pattern).toBe('scales'); // 預設中華穿山甲
    const pg = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', em, C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => pg({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(pg({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.pangolin?.scales).toBe('中華穿山甲');
    expect(PET_PATTERN_BREED.pangolin?.feather).toBe('巨地穿山甲');
    expect(pg({ pattern: 'scales' })).toContain('rotate(20'); // 中華穿山甲：外耳
    expect(pg({ pattern: 'feather' })).toContain('scale(1.45)'); // 巨地穿山甲：大鱗
  });
  it('台灣藍鵲：花紋對應鵲鳥，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'magpie', acc: 'none', fur: 'smooth' }, 99);
    expect(base.pattern).toBe('belly'); // 預設台灣藍鵲
    const mg = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'g', em, C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => mg({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(mg({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.magpie?.belly).toBe('台灣藍鵲');
    expect(PET_PATTERN_BREED.magpie?.vmark).toBe('喜鵲');
    expect(mg({ pattern: 'belly' })).toContain(C.art.pet20); // 台灣藍鵲：紅嘴紅腳
    expect(mg({ pattern: 'vmark' })).not.toContain(C.art.pet20); // 喜鵲：黑嘴黑腳
    expect(mg({ color: 2 })).toBe(mg({ color: 5 })); // 顏色依鳥種固定
  });
  it('台灣獼猴：花紋對應猴種，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'macaque', acc: 'none', fur: 'smooth' }, 99);
    expect(base.pattern).toBe('belly'); // 預設台灣獼猴
    const mq = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'q', em, C).svg;
    const all = PET_PART_OPTIONS.pattern.map(([v]) => mq({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(mq({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.macaque?.belly).toBe('台灣獼猴');
    expect(PET_PATTERN_BREED.macaque?.stripes).toBe('環尾狐猴');
    expect(mq({ pattern: 'vmark' })).toContain(C.art.pet12); // 金絲猴：藍臉
    expect(mq({ pattern: 'belly' })).not.toContain(C.art.pet12);
    expect(mq({ pattern: 'scales', tail: 'long' })).toBe(mq({ pattern: 'scales', tail: 'puff' })); // 紅毛猩猩沒有尾巴
    expect(mq({ color: 2 })).toBe(mq({ color: 5 })); // 毛色依猴種固定
  });
  it('梅花鹿：花紋對應鹿種，每種外觀都不同', () => {
    const base = applyPetPreset({ ...DEFAULT_PET_PARTS, habit: 'deer', acc: 'none', fur: 'smooth' }, 99);
    expect(base.pattern).toBe('spots'); // 預設台灣梅花鹿
    const dr = (x: Partial<PetParts>, em: 'open' | 'anim' = 'open') => petSvg({ ...base, ...x }, { ...look, stage: 2 }, 'q', em, C).svg;
    const shown = PET_PART_OPTIONS.pattern.map(([v]) => v).filter((v) => !isPetPatternHidden('deer', v));
    expect(shown).not.toContain('feather');
    expect(shown).toHaveLength(6); // 沒有獐與鼷鹿
    const all = shown.map((v) => dr({ pattern: v }));
    expect(new Set(all).size).toBe(all.length);
    expect(dr({ pattern: 'feather' })).toBe(dr({ pattern: 'spots' })); // 舊資料畫成台灣梅花鹿
    expect(fixPetPattern({ ...base, pattern: 'none' }).pattern).toBe('spots');
    expect(fixPetPattern({ ...base, habit: 'dog', pattern: 'none' }).pattern).toBe('none');
    expect(normalizePet({ ...base, pattern: 'feather' }, undefined).parts.pattern).toBe('spots');
    expect(checkPet({ name: '小鹿', parts: { ...base, pattern: 'none' }, scene: DEFAULT_PET_SCENE }, 99)).toBe('花紋的選項不正確');
    for (const v of PET_PART_OPTIONS.pattern) expect(bad(dr({ pattern: v[0] }, 'anim'))).toBe(false);
    expect(PET_PATTERN_BREED.deer?.spots).toBe('台灣梅花鹿');
    expect(PET_PATTERN_BREED.deer?.stripes).toBe('山羌');
    expect(dr({ pattern: 'spots', extra: 'antlers' })).not.toBe(dr({ pattern: 'spots', extra: 'none' }));
    expect(dr({ pattern: 'scales', tail: 'long' })).toBe(dr({ pattern: 'scales', tail: 'puff' })); // 駝鹿幾乎沒有尾巴
    expect(dr({ color: 2 })).toBe(dr({ color: 5 })); // 毛色依鹿種固定
  });
  it('所有背景組合與擺設', () => {
    for (const [key, opts] of Object.entries(PET_SCENE_OPTIONS)) for (const [v] of opts) for (const t of ['dawn', 'day', 'dusk', 'night'] as const) {
      const sc = { ...DEFAULT_PET_SCENE, [key]: v, props: PET_PROPS.map((p) => p[0]) } as PetScene;
      const { bg, night } = petSceneSvg(sc, t, C);
      expect(bad(bg + night + petPropsSvg(sc, { full: 20, clean: 20 }, t, 200, 'tennis', C))).toBe(false);
    }
  });
  it('背景分層：每種遠景 × 天氣 × 季節 × 時段都畫得出來，顏色全部來自 tokens', () => {
    for (const [far] of PET_SCENE_OPTIONS.far) for (const [weather] of PET_SCENE_OPTIONS.weather) for (const [season] of PET_SCENE_OPTIONS.season) for (const t of ['dawn', 'day', 'dusk', 'night'] as const) {
      const sc = { ...DEFAULT_PET_SCENE, far, weather, season, ground: PET_FAR_GROUND[far] } as PetScene;
      const s = petSceneLayers(sc, t, C);
      const all = s.sky + PET_LAYERS.map((k) => s.layers[k]).join('') + s.night + s.fx;
      expect(bad(all)).toBe(false);
      expect(s.indoor).toBe(far === 'window');
      expect(s.refl).toBe((weather === 'rain' || weather === 'storm') && far !== 'window');
      for (const k of ['far', 'mid', 'ground'] as const) if (s.layers[k]) expect(s.layers[k]).toMatch(/<\w/);
    }
    for (const [ground] of PET_SCENE_OPTIONS.ground) expect(bad(petSceneLayers({ ...DEFAULT_PET_SCENE, ground }, 'day', C).layers.ground)).toBe(false);
    expect(PET_LAYERS.map((k) => petParallax(k, false))).toEqual([0.03, 0.12, 0.3, 0.6, 0.8, 1]);
    expect(petParallax('mid', true)).toBe(0.92);
    expect(PET_FAR_GROUND).toMatchObject({ sea: 'sand', street: 'brick', window: 'wood' });
    // 不同卡片的漸層 id 不撞名
    expect(petSceneSvg(DEFAULT_PET_SCENE, 'day', C, 'a').bg).toContain('id="asky"');
  });
  it('手、食物、球、特效、卡片', () => {
    for (const tp of ['pat', 'poke', 'open', 'sponge']) for (const s of [0, 1, 2]) expect(bad(petHandSvg(tp, s, C))).toBe(false);
    // 手：每種手勢都有袖口、依膚色填色與外框；洗澡只畫海綿球，沒有手
    for (const tp of ['pat', 'poke', 'open']) for (const [s, fill, line] of [[0, 'hand1', 'hand2'], [1, 'hand3', 'hand4'], [2, 'hand5', 'hand6']] as const) {
      const h = petHandSvg(tp, s, C);
      expect(h).toContain(C.art.hand9);
      expect(h).toContain(`fill="${C.art[fill]}"`);
      expect(h).toContain(`stroke="${C.art[line]}"`);
      expect(h).not.toContain(C.art.props3);
    }
    expect(petHandSvg('hold', 0, C)).toBe(''); // 食物、球不畫手
    for (const s of [0, 1, 2]) {
      const sp = petHandSvg('sponge', s, C);
      expect(sp).toContain(C.art.props3);
      expect(sp).not.toContain(C.art.hand9);
      expect(sp).not.toContain(C.art[(['hand1', 'hand3', 'hand5'] as const)[s]]);
    }
    for (const [f] of PET_FOODS) for (const b of [0, 1, 2, 3]) expect(bad(petFoodSvg(f, b, 'm', C))).toBe(false);
    for (const [k] of PET_BALLS) expect(bad(petBallSvg(k, C))).toBe(false);
    for (const k of ['heart', 'star', 'z', 'bubble', 'note', 'tongue']) expect(petFxSvg(k, C)).not.toBe('');
    expect(bad(petCardSvg(DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, look, 'night', C))).toBe(false);
  });
});

describe('轉身影格', () => {
  const tags = (svg: string) => (svg.match(/<g[\s>]/g) ?? []).length - (svg.match(/<\/g>/g) ?? []).length;
  it('每種習性 1–4 格都畫得出來，<g> 成對', () => {
    expect(PET_TURN_FRAMES).toBe(4);
    for (const [habit] of PET_PART_OPTIONS.habit) for (const f of [1, 2, 3, 4] as const) {
      const svg = petTurnSvg({ ...DEFAULT_PET_PARTS, habit } as PetParts, look, 't', C, f);
      expect(bad(svg), `${habit}/${f}`).toBe(false);
      expect(tags(svg), `${habit}/${f}`).toBe(0);
    }
  });
  it('量測表涵蓋所有習性；頭寬逐格變窄且不小於側臉 95%', () => {
    for (const [habit] of PET_PART_OPTIONS.habit) {
      const H = PET_TURN_HEAD[habit];
      expect(H, habit).toBeDefined();
      const k = petTurnHeadScale(habit), w3 = k.x3 * H[1], w4 = k.x4 * H[2];
      expect(w3, habit).toBeGreaterThanOrEqual(w4);
      expect(w4, habit).toBeGreaterThanOrEqual(H[3] * 0.95 - 1e-9);
    }
  });
  it('側面可只畫身體或只畫頭；眼睛位置有回傳', () => {
    const p = DEFAULT_PET_PARTS as PetParts;
    const full = petSideSvg(p, look, 'q', C), body = petSideSvg(p, look, 'q', C, { head: 'none' }), head = petSideSvg(p, look, 'q', C, { head: 'only' });
    expect(body.svg).not.toContain('id="qse_open"');
    expect(head.svg).toContain('id="qse_open"');
    expect(head.svg).not.toContain('id="qs0"');
    expect(full.meta.ex).toBeTypeOf('number');
    expect(full.meta.ey).toBeTypeOf('number');
    const t = petSvg(p, look, 'p', 'open', C, { turn: 1, headOnly: true });
    expect(tags(t.svg)).toBe(0);
    expect(t.meta.ex).toBeGreaterThan(petSvg(p, look, 'p', 'open', C).meta.ex ?? 0);
  });
  it('轉角頭的裁切框乘上成長階段縮放（幼年頭不被切掉下半部）', () => {
    const p = { ...DEFAULT_PET_PARTS, habit: 'twbear' } as PetParts;
    for (const [stage, k] of [[0, 0.62], [1, 0.82], [2, 1]] as const) {
      const svg = petSvg(p, { ...look, stage }, 'p', 'open', C, { turn: 0.7, headOnly: true }).svg;
      const clip = svg.slice(svg.indexOf('<clipPath id="pho">'), svg.indexOf('</clipPath>', svg.indexOf('<clipPath id="pho">')));
      expect(clip.match(new RegExp(`transform="scale\\(${k}\\)"`, 'g'))).toHaveLength(2);
    }
  });
  it('鳥類轉角頭不畫耳朵', () => {
    const p = { ...DEFAULT_PET_PARTS, habit: 'bird' } as PetParts;
    const withEars = petSvg(p, look, 'p', 'open', C, { turn: 1 }).svg, head = petSvg(p, look, 'p', 'open', C, { turn: 1, headOnly: true }).svg;
    expect(head.length).toBeLessThan(withEars.length);
  });
});

describe('正面坐姿的前腳與大腿', () => {
  const look = { full: 80, mood: 80, clean: 80, stage: 2 };
  const art = (habit: string, body = 'round') => petSvg({ ...DEFAULT_PET_PARTS, habit, body } as never, look, 'gg', 'open', C).svg;
  const armOf = (svg: string) => { const m = svg.match(/<g transform="translate\(([-\d.]+),([-\d.]+)\)"><g id="gga[lr]"[^>]*>/); return m ? { x: Number(m[1]), y: Number(m[2]) } : null; };
  it('貓、貓科、獼猴、鹿的前腳落在地面、靠近身體中線，後腳在外側', () => {
    for (const h of ['cat', 'leopardcat', 'macaque', 'deer']) for (const b of ['round', 'drop', 'square']) {
      const svg = art(h, b), a = armOf(svg)!;
      expect(Math.abs(a.x)).toBeLessThanOrEqual(13);
      expect(svg).toContain(`data-leg="${-a.y - 6.5}"`); // 舞台用來算抬腳（腳掌到轉軸的距離）
      expect(svg).toContain(`cy="${-a.y - 6.5}" rx="8.6" ry="5.4"`); // 腳掌中心在地面上方 6.5（a.y 是腳柱圓頂中心，也是轉軸）
    }
  });
  it('圓胖體型的肩膀比較低，前腳不會碰到嘴巴', () => {
    expect(armOf(art('cat', 'square'))!.y).toBeGreaterThan(armOf(art('cat', 'drop'))!.y);
  });
  it('穿山甲維持抱胸的前腳，鳥沒有前腳', () => {
    expect(art('pangolin')).not.toContain('rx="8.6" ry="5.4"');
    expect(armOf(art('bird'))).toBeNull();
  });
});
