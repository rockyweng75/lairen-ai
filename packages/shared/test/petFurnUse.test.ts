import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const tokens = JSON.parse(readFileSync(resolve(__dirname, '../../../design/tokens.json'), 'utf8'));
import { PET_FURN_MOTIONS, PET_FURN_USES, PET_FURNITURE_OPTIONS, PET_MOVABLE_PROPS, petFurnUsable, petFurnScale, petFurnFrontSvg, PET_FURN_FRONT, type PetArtColors, petPropX, petPropsSvg, DEFAULT_PET_SCENE, PET_FURN_SIDE, PET_FURN_PROFILE, PET_FAR_DY, PET_FAR_EDGE, PET_NEAR_PROPS, petSceneLayers, PET_FURN_SIZE, PET_HOME_ZOOM, PET_FURN_HABITS, petFurnLine, PET_FURN_TRICKS, petFurnTricks, petFxSvg, PET_HABITS, type PetProp } from '../src';

describe('傢俱的專屬動作', () => {
  const uses = Object.entries(PET_FURN_USES) as [PetProp, NonNullable<(typeof PET_FURN_USES)[PetProp]>][];
  it('30 種新傢俱都有專屬動作；舊傢俱（沙發、鞦韆、吊床…）也有', () => {
    for (const [k] of PET_FURNITURE_OPTIONS) expect(PET_FURN_USES[k], k).toBeTruthy();
    for (const k of ['sofa', 'cushion', 'swing', 'hammock', 'pool', 'piano', 'cattree', 'bench'] as const) expect(PET_FURN_USES[k], k).toBeTruthy();
  });
  it('都是可以移動的傢俱、所有物種都能做的動作；台詞只描述樣子；坐上去的高度合理', () => {
    for (const [k, u] of uses) {
      expect(PET_MOVABLE_PROPS, k).toContain(k);
      expect(PET_FURN_MOTIONS as readonly string[], k).toContain(u.motion);
      expect(u.line, k).toMatch(/^（.+）$/);
      expect(u.sec, k).toBeGreaterThan(1);
      expect(u.dy, k).toBeLessThanOrEqual(Math.max(0, (PET_FURN_FRONT[k]?.y ?? 255) - 255)); // 戲水池在前面一點：走進池裡
      expect(u.dy, k).toBeGreaterThanOrEqual(-45);
      expect(petPropX({}, k), k).toBeGreaterThanOrEqual(20);
    }
  });
  it('舞台引擎每個動作都做得出來', () => {
    const engine = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    for (const m of PET_FURN_MOTIONS) expect(engine, m).toContain(`case '${m}'`);
  });
  it('只挑場景裡擺了而且有動作的', () => {
    expect(petFurnUsable(['bed', 'bowl', 'sofa', 'ball', 'trampoline', 'windmill'])).toEqual(['sofa', 'trampoline']);
    expect(petFurnUsable([])).toEqual([]);
  });
});

describe('用傢俱時寵物大小跟傢俱相稱', () => {
  it('平常縮到跟傢俱相稱，用傢俱時再縮一點；越小的階段縮得越少、不會放大', () => {
    // 平常已縮到 PET_HOME_ZOOM；用傢俱時再縮到成熟期原寸的 PET_FURN_SIZE
    expect(PET_HOME_ZOOM).toBeLessThan(1);
    expect(PET_FURN_SIZE).toBeLessThan(PET_HOME_ZOOM);
    expect(petFurnScale(2) * PET_HOME_ZOOM).toBeCloseTo(PET_FURN_SIZE);
    expect(petFurnScale(0)).toBeGreaterThanOrEqual(petFurnScale(1));
    expect(petFurnScale(1)).toBeGreaterThan(petFurnScale(2));
    for (const s of [0, 1, 2]) expect(petFurnScale(s)).toBeLessThanOrEqual(1);
    expect(petFurnScale(2, 1)).toBeCloseTo(PET_FURN_SIZE); // 不縮的舞台（AR）
  });
  it('舞台引擎套用縮放', () => {
    expect(readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8')).toContain('petFurnScale(S.stage, ZM)');
  });
});

const C = { palettes: tokens.pet.palettes.map((p: { value: string[] }) => p.value), art: tokens.pet.art } as unknown as PetArtColors;
describe('傢俱前緣蓋住寵物', () => {
  it('有前緣的都是有專屬動作的擺設，畫在擺設的位置', () => {
    for (const k of Object.keys(PET_FURN_FRONT)) {
      expect(PET_FURN_USES[k as PetProp], k).toBeDefined();
      expect(petFurnFrontSvg(k, 123, C)).toContain(`translate(123,${PET_FURN_FRONT[k].y + PET_FAR_DY})`); // 前緣跟著傢俱在遠景
    }
    expect(petFurnFrontSvg('sofa', 100, C)).toBe('');
  });
  it('舞台在寵物上面一層畫前緣，走過去時跑向遠景變小', () => {
    const eng = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    expect(eng).toContain('petFurnFrontSvg(act.fk');
    expect(eng).toContain('act.zoom = [1, petFurnScale(S.stage, ZM)]');
    expect(readFileSync(resolve(__dirname, '../../../app/scripts/gen-pet-stage.js'), 'utf8')).toMatch(/id="pp">.*<\/g><g id="furnF">/);
  });
});

describe('傢俱跟著動', () => {
  it('每件擺設的圖層都標上 data-k，舞台才找得到要動哪一件', () => {
    const svg = petPropsSvg({ ...DEFAULT_PET_SCENE, props: ['swing', 'sofa', 'trampoline', 'hammock'] }, { full: 80, clean: 80 }, 'day', 200, 'tennis', C);
    for (const k of ['swing', 'sofa', 'trampoline', 'hammock']) expect(svg, k).toContain(`data-k="${k}"`);
  });
});

describe('使用位置合理（不擋住傢俱、真的在裡面或上面）', () => {
  it('看、聽、玩的傢俱站在旁邊：不坐上去、沒有前緣、沒有專屬編排', () => {
    for (const k of PET_FURN_SIDE) {
      const u = PET_FURN_USES[k]!;
      expect(u.spot, k).toBe('side');
      expect(u.dy, k).toBe(0);
      expect(u.fx, k).toBeUndefined();
      expect(PET_FURN_FRONT[k], k).toBeUndefined();
    }
    expect(PET_FURN_USES.sofa!.spot).toBeUndefined();
    expect(PET_FURN_USES.tv!.spot).toBe('side');
  });
  it('躲進帳篷、鑽隧道有前緣蓋住寵物；帳篷前緣留門洞', () => {
    expect(PET_FURN_FRONT.tent.draw(C.art)).toContain('fill-rule="evenodd"');
    expect(PET_FURN_USES.tunnel!.fx).toBe('tunnel');
    expect(petFurnFrontSvg('tunnel', 80, C)).not.toMatch(/^<g[^>]*><ellipse/); // 不重畫地面陰影
  });
  it('翹翹板的板子可以單獨翹（class board）', () => {
    expect(petPropsSvg({ ...DEFAULT_PET_SCENE, props: ['seesaw'] }, { full: 80, clean: 80 }, 'day', 200, 'tennis', C)).toContain('class="board"');
  });
  it('舞台：走到使用位置；有專屬編排時不疊基礎動作的跳躍；鞦韆寵物跟著座板同方向擺', () => {
    const eng = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    expect(eng).toContain('furnSpot(k)');
    expect(eng).toContain("if ((fu.fx && fu.fx !== 'tunnel') || fu.profile) { y = 0; sx = 1; sy = 1; } else y *= furnK;");
    expect(eng).toContain('walkX = PX - Math.sin(a) * 75');
  });
});

describe('側面用傢俱', () => {
  it('要面對傢俱做事的用側面圖：都站在旁邊（滑梯除外），收音機、暖爐、沙發、鞦韆維持正面', () => {
    for (const k of PET_FURN_PROFILE) {
      expect(PET_FURN_USES[k]!.profile, k).toBe(true);
      if (k !== 'slide') expect(PET_FURN_SIDE, k).toContain(k);
    }
    for (const k of ['radio', 'heater', 'sofa', 'swing'] as const) expect(PET_FURN_USES[k]!.profile, k).toBeUndefined();
  });
  it('舞台：側面傢俱維持側面圖，每個用到的動作都有側面版本', () => {
    const eng = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    expect(eng).toContain('(act && (act.fside || act.jump) && [0, 0])');
    const side = eng.slice(eng.indexOf('} else if (act && (act.fside || act.jump)) {'));
    /* 滑梯、氣球、貓抓板有專屬側面姿勢（不靠基礎動作） */
    for (const k of PET_FURN_PROFILE) if (!['slide', 'balloons', 'scratcher'].includes(k)) expect(side, k).toContain(`case '${PET_FURN_USES[k]!.motion}'`);
    for (const k of ['balloons', 'scratcher']) expect(side, k).toContain(`act.fk === '${k}'`);
  });
});

describe('前景與遠景', () => {
  const svg = petPropsSvg({ ...DEFAULT_PET_SCENE, props: ['sofa', 'tv', 'bed', 'bowl', 'plant'], layout: { sofa: 100, tv: 250 } }, { full: 80, clean: 80 }, 'day', 200, 'tennis', C);
  const yOf = (k: string) => Number(new RegExp(`data-k="${k}" transform="translate\\([-\\d.]+,([-\\d.]+)\\)`).exec(svg)![1]);
  it('傢俱在遠景（往上移、在分界以上），窩和碗留在前景', () => {
    expect(PET_FAR_DY).toBeLessThan(0);
    expect(yOf('sofa')).toBe(250 + PET_FAR_DY);
    expect(yOf('tv')).toBeLessThanOrEqual(PET_FAR_EDGE);
    expect(yOf('plant')).toBeLessThanOrEqual(PET_FAR_EDGE);
    for (const k of PET_NEAR_PROPS) expect(yOf(k), k).toBeGreaterThan(PET_FAR_EDGE);
  });
  it('地面畫出前景與遠景的分界', () => {
    for (const far of ['hill', 'window'] as const) expect(petSceneLayers({ ...DEFAULT_PET_SCENE, far, time: 'day', season: 'spring', weather: 'sunny' }, 'day', C).layers.ground, far).toContain(`M-16,${PET_FAR_EDGE}H`);
  });
  it('舞台：去用傢俱時邊縮小邊走進遠景，用完走回前景', () => {
    const eng = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    expect(eng).toContain('act.far = [0, 1]');
    expect(eng).toContain('act.far = [farK, 0]');
    expect(eng).toContain('y += PET_FAR_DY * farK;');
  });
});

describe('每種動物用傢俱的差異', () => {
  it('每種動物都有上下傢俱的方式、對水的態度與彈跳幅度', () => {
    for (const [h] of PET_HABITS) {
      const fh = PET_FURN_HABITS[h];
      expect(fh, h).toBeTruthy();
      expect(['leap', 'bound', 'hop', 'scramble', 'fly', 'climb', 'waddle', 'lumber']).toContain(fh.mount);
      expect(['hate', 'love', 'bathe', 'dip']).toContain(fh.water);
      expect(fh.bounce).toBeGreaterThan(0.4);
      expect(fh.bounce).toBeLessThan(1.5);
      for (const k of Object.keys(fh.lines)) expect(PET_FURN_USES[k as keyof typeof PET_FURN_USES], `${h}.${k}`).toBeTruthy();
    }
  });
  it('會飛的用飛的，貓討厭洗澡、狗喜歡玩水', () => {
    expect(PET_FURN_HABITS.bird.mount).toBe('fly');
    expect(PET_FURN_HABITS.magpie.mount).toBe('fly');
    expect(PET_FURN_HABITS.cat.water).toBe('hate');
    expect(PET_FURN_HABITS.dog.water).toBe('love');
    expect(PET_FURN_HABITS.rabbit.bounce).toBeGreaterThan(PET_FURN_HABITS.twbear.bounce);
  });
  it('台詞：有專屬的用專屬的，沒有就用傢俱預設', () => {
    expect(petFurnLine('dog', 'pool')).toBe(PET_FURN_HABITS.dog.lines.pool);
    expect(petFurnLine('deer', 'sofa')).toBe(PET_FURN_USES.sofa?.line);
  });
  it('舞台：跳上傢俱的過場與物種資料都有接上', () => {
    const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    expect(js).toContain('INIT.furnHabits');
    expect(js).toContain('act.tr = mt ?');
    expect(js).toContain("ph = 'in'");
  });
});

describe('過場的例外', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('帳篷、狗屋低頭鑽進去；討厭水的慢慢踩進水裡；鳥飛上滑梯', () => {
    expect(js).toContain("const CRAWL = { tent: 1, doghouse: 1 }");
    expect(js).toContain("WET[k] && H.water === 'hate' ? 'tiptoe'");
    expect(js).toContain("FHB.mount === 'fly' && !RM) { /* 鳥：直接飛到滑梯頂端 */");
  });
});

describe('傢俱的小把戲', () => {
  it('每個把戲都對應到側面用的傢俱，跳上去的有高度與範圍，弄掉東西只發生在上面', () => {
    for (const [k, list] of Object.entries(PET_FURN_TRICKS)) {
      if (!list!.every((tr) => tr.always)) expect(PET_FURN_PROFILE, k).toContain(k);
      for (const tr of list!) {
        expect(tr.line).toMatch(/^（.+）$/);
        if (tr.kind === 'top') { expect(tr.dy!, k).toBeLessThan(tr.always ? -8 : -15); expect(tr.dx!, k).toBeGreaterThanOrEqual(0); }
        else { expect(tr.dy, k).toBeUndefined(); expect(tr.drop, k).toBeUndefined(); }
      }
    }
  });
  it('魚缸會探頭、鋼琴會伸手或跳上去亂踩、書櫃跳上去會弄掉書', () => {
    expect(PET_FURN_TRICKS.fishtank!.map((t) => t.kind)).toEqual(['rear', 'top']);
    expect(PET_FURN_TRICKS.piano!.map((t) => t.kind)).toEqual(['paw', 'top']);
    expect(PET_FURN_TRICKS.shelf!.find((t) => t.kind === 'top')!.drop).toBe('book');
  });
  it('跳不上去的動物不會挑到跳上去的把戲', () => {
    expect(petFurnTricks('cat', 'shelf').map((t) => t.kind)).toEqual(['rear', 'top']);
    expect(petFurnTricks('rabbit', 'shelf').map((t) => t.kind)).toEqual(['rear']);
    expect(petFurnTricks('twbear', 'desk')).toEqual([]);
    expect(petFurnTricks('bird', 'fishtank').map((t) => t.kind)).toContain('top');
    expect(petFurnTricks('cat', 'fishtank').map((t) => t.kind)).toEqual(['rear']);
    expect(petFurnTricks('macaque', 'fishtank').map((t) => t.kind)).toEqual(['rear']);
    expect(petFurnTricks('cat', 'sofa')).toEqual([]);
  });
  it('弄掉的東西都有圖', () => {
    for (const k of ['book', 'cup', 'pen']) expect(petFxSvg(k, C), k).toMatch(/^<(rect|path)/);
  });
  it('舞台：把戲資料接上、走過去前先挑好、遠景位置在 farK 更新後才算', () => {
    const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
    expect(js).toContain('INIT.furnTricks');
    expect(js).toContain('nextTrick = { k, tr: pickTrick(k, want) }');
    expect(js).toContain('function spawnFall(');
    expect(js.indexOf('const FD = PET_FAR_DY * farK;')).toBeGreaterThan(js.indexOf('farK = act.zoomed ? 1 : Math.min(1, p * 6);'));
  });
});

describe('樂器與畫架', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('畫架避開調色盤，站起來前腳碰得到；吉他平放，每隻動物都跳上去亂踩', () => {
    expect(petFurnTricks('twbear', 'guitar')).toEqual([expect.objectContaining({ kind: 'top', always: true, keys: true })]);
    expect(js).toContain('const al = L.find((tr) => tr.always); if (al) return al;');
    expect(js).toMatch(/const INSTR = \{ easel: \{ side: -1, lean: \d+ \}, wardrobe: \{ side: -1, lean: \d+ \}/);
    expect(js).toContain('let sd = INSTR[k] && INSTR[k].side ? INSTR[k].side : near;');
  });
  it('畫畫在畫布上留下顏料（用完收起來）；跳上小鼓踩出聲音，鼓棒放在地上不浮空', () => {
    expect(PET_FURN_USES.drum!.dy).toBeLessThan(-20);
    expect(PET_FURN_SIDE).not.toContain('drum');
    expect(js).toContain("act.fk === 'drum' && ph === 'mid'");
    expect(js).toContain('fa.paint = document.createElementNS');
    expect(js).toContain('if (furnAnim.paint) furnAnim.paint.remove();');
    for (const c of ['bgSign1', 'bgSign2', 'bgSign3', 'bgSign5', 'props3', 'pet15']) expect(js).toContain(`'${c}'`);
  });
});

describe('氣球、衣櫃、信箱、貓抓板', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('信箱、衣櫃每次都站起來（衣櫃門會打開）', () => {
    expect(petFurnTricks('dog', 'mailbox')).toEqual([expect.objectContaining({ kind: 'rear', always: true })]);
    expect(petFurnTricks('cat', 'wardrobe')).toEqual([expect.objectContaining({ kind: 'rear', always: true })]);
    expect(js).toContain("if (act.fk === 'wardrobe') furnFx(fa, 'door'");
  });
  it('氣球跳起來往上搆、碰到會晃；貓抓板前腳輪流抓、掉木屑', () => {
    expect(PET_FURN_PROFILE).toContain('balloons');
    expect(PET_FURN_PROFILE).toContain('scratcher');
    expect(js).toContain("furnFx(fa, 'bob', `rotate(");
    expect(js).toContain("spawnAt('crumb'");
  });
});

describe('傢俱的小細節', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('玩具箱丟出玩具、仙人掌扎到往後彈、飲水機嘴邊濺水、餵食器掉飼料、望遠鏡會轉、坐墊先踩踩', () => {
    for (const k of ['toyball', 'bone', 'toystar']) { expect(petFxSvg(k, C), k).toMatch(/^<(circle|path)/); expect(js).toContain(`'${k}'`); }
    for (const s of ["act.fk === 'cactus' && p > 0.35", "act.fk === 'waterer' && t - (act.lastSp", "act.fk === 'feeder' && !act.kib", "act.fk === 'telescope'", "act.fk === 'cushion' && pm > 0.22"]) expect(js).toContain(s);
  });
});

describe('立燈、電風扇、暖爐、沙發', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('立燈站起來撥拉繩、燈一亮一暗（用完熄掉）；電風扇吹風；暖爐趴著睡；沙發先轉圈', () => {
    expect(petFurnTricks('cat', 'floorlamp')).toEqual([expect.objectContaining({ kind: 'rear', always: true })]);
    expect(js).toContain("if (furnAnim.glowEl) furnAnim.glowEl.setAttribute('opacity', '0');");
    expect(petFxSvg('wind', C)).toMatch(/^<path/);
    expect(js).toContain('function spawnWind(');
    expect(PET_FURN_USES.heater!.motion).toBe('doze');
    expect(js).toContain('sofa: 1 };');
  });
});

describe('坐的高度與小動作', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('長椅、椅子坐在座面上（長椅座面 -10、椅子座面 -25，畫在 y=254）', () => {
    expect(254 - 10 - 255).toBeGreaterThanOrEqual(PET_FURN_USES.bench!.dy - 1);
    expect(PET_FURN_USES.bench!.dy).toBe(-12);
    expect(PET_FURN_USES.chair!.dy).toBe(-25);
  });
  it('懶骨頭越陷越深、收音機跟著節拍彈、長椅晃腳張望、海灘傘被風吹、地墊翻身打滾', () => {
    for (const k of ['beanbag', 'radio', 'bench', 'parasol', 'rug']) expect(js).toContain(`if (act.fk === '${k}'`);
  });
});

describe('會飛的直接停上去', () => {
  it('鳥停在燈罩、信箱頂上；其他動物站起來搆', () => {
    for (const k of ['floorlamp', 'mailbox'] as const) {
      expect(petFurnTricks('bird', k)[0]).toEqual(expect.objectContaining({ kind: 'top', always: true }));
      expect(petFurnTricks('cat', k)).toEqual([expect.objectContaining({ kind: 'rear', always: true })]);
    }
  });
});

describe('搖椅、吊床的前緣', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('座板扶手、吊床布兜蓋在寵物前面，前緣跟著傢俱一起晃', () => {
    expect(petFurnFrontSvg('rocker', 90, C)).toContain('M14,-28V-40H20');
    expect(petFurnFrontSvg('hammock', 90, C)).toContain('class="sway"');
    expect(PET_FURN_USES.rocker!.dy).toBe(-26);
    expect(PET_FURN_USES.hammock!.dy).toBe(-30);
    expect(js).toContain("const F = $('furnF').firstElementChild;");
  });
});

describe('椅子', () => {
  it('椅背加高到 −80（比坐著的寵物高），坐上去還看得到椅背頂', () => {
    expect(petPropsSvg({ ...DEFAULT_PET_SCENE, props: ['chair'] }, { full: 90, clean: 90 }, 'day', 262, 'tennis', C)).toContain('M-16,-78Q0,-88 16,-78');
  });
});

describe('搖椅、搖籃一起搖', () => {
  const js = readFileSync(resolve(__dirname, '../../../app/pet-stage/engine.js'), 'utf8');
  it('寵物跟傢俱繞同一個支點轉（躺著的姿勢也跟著搖；吊床繞吊點）', () => {
    expect(js).toContain('rockY = 202 + FD;');
    expect(js).toContain("rockA = Math.sin(t * 2.4) * 6 * qA; rockX = PX; rockY = 254 + FD;");
    expect(js).toContain('rotate(${r(rockA * 10) / 10},${r(rockX)},${r(rockY)})');
  });
});
