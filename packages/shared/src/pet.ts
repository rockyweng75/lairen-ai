/**
 * 電子寵物（#147）：狀態推算、經驗值與等級、部位選項與解鎖、資料驗證。
 * 全部是純函式；狀態、經驗值、等級都不存，一律由家裡現有的資料推算（避免同步衝突）。
 * 只存 Pet（id＝成員 id）：名字、部位、背景（docs/data-model.md §12）。
 */
import { PET_BG_DECOR_OPTIONS, PET_FURNITURE_OPTIONS, PET_WALL_DECOR } from './petPropArt';
import { addDays } from './stock';
import type { PetFace, PetTime } from './petArt';
import { petPropX } from './petArt';
import { PET_ACC_ART, PET_ACC_ART_KEYS } from './petAccArt';

// ── 部位與背景選項 ─────────────────────────────────

/** [值, 名稱, 解鎖等級] */
export type PetOption = readonly [string, string, number];

export const PET_HABITS = [
  ['cat', '貓', 1], ['dog', '狗', 1], ['rabbit', '兔', 1], ['hamster', '倉鼠', 1], ['bird', '鳥', 1], ['raptor', '猛禽', 1],
  ['twbear', '熊', 1], ['leopardcat', '貓科', 1], ['pangolin', '穿山甲', 1], ['magpie', '台灣藍鵲', 1], ['macaque', '台灣獼猴', 1], ['deer', '梅花鹿', 1],
] as const satisfies readonly PetOption[];

export const PET_PART_OPTIONS = {
  habit: PET_HABITS,
  body: [['round', '標準', 1], ['drop', '修長', 1], ['square', '圓胖', 1]],
  fur: [['tuft', '呆毛', 1], ['fluffy', '蓬鬆', 1], ['smooth', '光滑', 1]],
  ears: [['cat', '貓耳', 1], ['bunny', '兔耳', 1], ['lop', '垂耳', 1], ['bear', '熊耳', 1], ['none', '沒有', 1]],
  extra: [['none', '沒有', 1], ['wings', '小翅膀', 3], ['antenna', '觸角', 5], ['horns', '小角', 6], ['antlers', '鹿角', 1]],
  eyes: [['round', '圓點眼', 1], ['bean', '豆豆眼', 1], ['sparkle', '亮眼', 1]],
  mouth: [['cat', '貓嘴＋鬍鬚', 1], ['smile', '微笑', 1], ['beak', '小嘴喙', 1]],
  tail: [['curl', '捲尾', 1], ['long', '長尾', 1], ['puff', '毛球', 1], ['none', '沒有', 1]],
  pattern: [['belly', '白肚', 1], ['spots', '斑點', 1], ['stripes', '條紋', 1], ['vmark', '胸前白 V', 1], ['scales', '鱗片', 1], ['solid', '純色短毛', 1], ['feather', '長飾毛', 1], ['none', '沒有', 1]],
  acc: [['none', '沒有', 1], ['sprout', '小芽', 1], ['bow', '領結', 1], ['scarf', '圍巾', 2], ['hat', '派對帽', 3], ['flower', '小花', 5],
    ['bell', '鈴鐺', 2], ['glasses', '圓眼鏡', 4], ['beanie', '毛線帽', 4], ['crown', '小皇冠', 7],
    ['hairbow', '蝴蝶結髮夾', 2], ['bandana', '領巾', 3], ['headphones', '耳機', 5], ['straw', '草帽', 6],
    ['necktie', '領帶', 3], ['sunglasses', '太陽眼鏡', 5], ['chefhat', '廚師帽', 6], ['halo', '天使光環', 9],
    // 第二批（畫法在 petAccArt.ts）
    ['beret', '貝雷帽', 3], ['cap', '棒球帽', 2], ['bucket', '漁夫帽', 3], ['santa', '聖誕帽', 4], ['cowboy', '牛仔帽', 6], ['pirate', '海盜帽', 7],
    ['witchhat', '魔法帽', 6], ['tophat', '紳士高帽', 7], ['bunnyband', '兔耳髮箍', 3], ['catband', '貓耳髮箍', 3], ['flowercrown', '花環', 4], ['leafcrown', '桂冠', 8],
    ['unicorn', '獨角獸角', 8], ['devilhorns', '小惡魔角', 6], ['propeller', '竹蜻蜓帽', 5], ['helmet', '安全帽', 4], ['graduation', '學士帽', 9], ['tiara', '小后冠', 8],
    ['frog', '青蛙帽', 5], ['mushroom', '香菇帽', 5], ['egg', '蛋殼帽', 2], ['pudding', '布丁帽', 4], ['headband', '運動頭帶', 2], ['sailor', '水手帽', 4],
    ['nightcap', '睡帽', 2], ['strawberry', '草莓帽', 5],
    ['star', '小星星', 7], ['cloud', '小雲朵', 4], ['heartfloat', '愛心泡泡', 3],
    ['hairclip', '星星髮夾', 2], ['hibiscus', '扶桑花', 3], ['cherry', '櫻桃髮飾', 2], ['feather', '羽毛', 4], ['earring', '耳環', 5], ['maple', '楓葉', 3], ['clover', '幸運草', 6],
    ['monocle', '單片眼鏡', 7], ['squareglasses', '方框眼鏡', 3], ['heartglasses', '愛心眼鏡', 4], ['starglasses', '星星眼鏡', 5], ['goggles', '護目鏡', 5], ['eyepatch', '眼罩', 6], ['mask', '舞會面具', 8],
    ['medal', '金牌', 8], ['pearls', '珍珠項鍊', 7], ['heartlocket', '愛心項鍊', 5], ['cape', '小披風', 6], ['lei', '花圈', 4], ['bib', '口水巾', 1], ['collartag', '名牌項圈', 1]],
} as const satisfies Record<string, readonly PetOption[]>;

export type PetPartKey = keyof typeof PET_PART_OPTIONS;
/** 習性選狗時，花紋對應的名犬（外觀依此畫出名犬特徵） */
export const DOG_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '柴犬', spots: '大麥町', stripes: '台灣犬', vmark: '哈士奇', scales: '貴賓', solid: '拉不拉多', feather: '黃金獵犬', none: '米克斯' };
/** 貓的花紋對應品種（作圖見 petArt.ts） */
export const CAT_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '賓士貓', spots: '三花', stripes: '虎斑', vmark: '暹羅', scales: '玳瑁', solid: '純色貓', feather: '布偶貓', none: '米克斯' };
/** 兔的花紋對應品種 */
export const RABBIT_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '荷蘭兔', spots: '英國斑點兔', stripes: '野兔色', vmark: '喜馬拉雅兔', scales: '雷克斯兔', solid: '純色兔', feather: '獅子兔', none: '米克斯' };
/** 倉鼠的花紋對應品種 */
export const HAMSTER_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '黃金鼠', spots: '三線鼠', stripes: '公婆鼠', vmark: '布丁鼠', scales: '熊貓鼠', solid: '純色鼠', feather: '長毛鼠', none: '米克斯' };
/** 鳥的花紋對應品種 */
export const BIRD_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '文鳥', spots: '玄鳳鸚鵡', stripes: '虎皮鸚鵡', vmark: '愛情鳥', scales: '和尚鸚鵡', solid: '金絲雀', feather: '鳳頭鸚鵡', none: '米克斯' };
/** 猛禽的花紋對應品種（鷹類與貓頭鷹） */
export const RAPTOR_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '大冠鷲', spots: '領角鴞', stripes: '鳳頭蒼鷹', vmark: '白頭海鵰', scales: '倉鴞', solid: '遊隼', feather: '雪鴞', none: '褐林鴞' };
/** 熊的花紋對應種類 */
export const BEAR_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '馬來熊', spots: '貓熊', stripes: '小熊貓', vmark: '台灣黑熊', scales: '眼鏡熊', solid: '棕熊', feather: '北極熊', none: '泰迪熊' };
/** 貓科的花紋對應種類 */
export const WILDCAT_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '獵豹', spots: '石虎', stripes: '老虎', vmark: '山貓', scales: '花豹', solid: '美洲獅', feather: '獅子', none: '雲豹' };
/** 穿山甲的花紋對應種類（全世界 8 種） */
export const PANGOLIN_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '馬來穿山甲', spots: '印度穿山甲', stripes: '菲律賓穿山甲', vmark: '白腹穿山甲', scales: '中華穿山甲', solid: '黑腹穿山甲', feather: '巨地穿山甲', none: '南非地穿山甲' };
/** 各習性的花紋品種名（沒有的習性只顯示花紋名） */
export const MAGPIE_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '台灣藍鵲', spots: '星鴉', stripes: '松鴉', vmark: '喜鵲', scales: '綠鵲', solid: '樹鵲', feather: '紅嘴藍鵲', none: '灰喜鵲' };
export const MACAQUE_PATTERN_BREED: Record<PetParts['pattern'], string> = { belly: '台灣獼猴', spots: '日本獼猴', stripes: '環尾狐猴', vmark: '金絲猴', scales: '紅毛猩猩', solid: '黑猩猩', feather: '松鼠猴', none: '白掌長臂猿' };
export const DEER_PATTERN_BREED: Partial<Record<PetParts['pattern'], string>> = { spots: '台灣梅花鹿', belly: '白尾鹿', stripes: '山羌', vmark: '馴鹿', scales: '駝鹿', solid: '水鹿' };
/** 某些習性不提供的花紋（梅花鹿沒有長飾毛、沒有）；選不到，舊資料改成該習性的預設花紋 */
export const PET_HIDDEN_PATTERNS: Partial<Record<PetParts['habit'], PetParts['pattern'][]>> = { deer: ['feather', 'none'] };
export const isPetPatternHidden = (habit: PetParts['habit'], pattern: PetParts['pattern']) => !!PET_HIDDEN_PATTERNS[habit]?.includes(pattern);
/** 換習性後花紋不提供時，改成該習性預設外型的花紋 */
export const fixPetPattern = (parts: PetParts): PetParts => isPetPatternHidden(parts.habit, parts.pattern) ? { ...parts, pattern: (PET_PRESETS[parts.habit]?.pattern as PetParts['pattern'] | undefined) ?? DEFAULT_PET_PARTS.pattern } : parts;
export const PET_PATTERN_BREED: Partial<Record<string, Partial<Record<PetParts['pattern'], string>>>> = { dog: DOG_PATTERN_BREED, cat: CAT_PATTERN_BREED, rabbit: RABBIT_PATTERN_BREED, hamster: HAMSTER_PATTERN_BREED, bird: BIRD_PATTERN_BREED, raptor: RAPTOR_PATTERN_BREED, twbear: BEAR_PATTERN_BREED, leopardcat: WILDCAT_PATTERN_BREED, pangolin: PANGOLIN_PATTERN_BREED, magpie: MAGPIE_PATTERN_BREED, macaque: MACAQUE_PATTERN_BREED, deer: DEER_PATTERN_BREED };

export const PET_PART_LABEL: Record<PetPartKey, string> = { habit: '習性', body: '體型', fur: '毛髮', ears: '耳朵', extra: '特徵', eyes: '眼睛', mouth: '嘴巴', tail: '尾巴', pattern: '花紋', acc: '配件' };
export type PetHabit = (typeof PET_HABITS)[number][0];
/** accColor：配件顏色（PET_ACC_COLOR_NAMES 的索引；沒設定＝0「原色」，依配件而定） */
export type PetParts = { [K in PetPartKey]: (typeof PET_PART_OPTIONS)[K][number][0] } & { color: number; accColor?: number };

/** 玩家自選的配件顏色（色碼在 petArt 的 petAccColors，順序相同；0＝各配件的原色） */
export const PET_ACC_COLOR_NAMES = ['原色', '紅', '黃', '粉', '藍', '綠', '紫', '白'] as const;
/** 可以換顏色的配件（小芽、小花是植物；廚師帽固定白色） */
export const PET_ACC_TINTABLE: readonly PetParts['acc'][] = ['bow', 'scarf', 'hat', 'bell', 'glasses', 'beanie', 'crown', 'hairbow', 'bandana', 'headphones', 'straw', 'necktie', 'sunglasses', 'halo',
  ...(PET_ACC_ART_KEYS.filter((k) => PET_ACC_ART[k].tint) as PetParts['acc'][])];

/** 顏色的名稱（色碼在 design/tokens.json pet.palettes，順序相同） */
export const PET_COLOR_NAMES = ['薄荷', '奶茶', '粉桃', '天空', '灰灰', '檸檬', '葡萄', '墨黑', '藍鵲藍', '栗棕'] as const;

export const PET_SCENE_OPTIONS = {
  time: [['auto', '依現在時間', 1], ['day', '白天', 1], ['dusk', '黃昏', 1], ['night', '夜晚', 1]],
  season: [['auto', '依現在月份', 1], ['spring', '春', 1], ['summer', '夏', 1], ['autumn', '秋', 1], ['winter', '冬', 1]],
  weather: [['auto', '跟著現在', 1], ['sunny', '晴', 1], ['cloudy', '多雲', 1], ['fog', '起霧', 1], ['rain', '下雨', 1], ['storm', '雷雨', 1], ['snow', '下雪', 1]],
  far: [['hill', '山丘', 1], ['city', '城市', 1], ['window', '室內', 1], ['sea', '海邊', 3], ['forest', '森林', 3], ['street', '街景', 5]],
  ground: [['grass', '草地', 1], ['wood', '木地板', 1], ['carpet', '地毯', 1], ['sand', '沙灘', 1], ['brick', '紅磚', 1]],
} as const satisfies Record<string, readonly PetOption[]>;
export type PetSceneKey = keyof typeof PET_SCENE_OPTIONS;
export const PET_SCENE_LABEL: Record<PetSceneKey, string> = { time: '時段', season: '季節', weather: '天氣', far: '遠景', ground: '地面' };

export const PET_PROPS = [['bed', '窩', 1], ['bowl', '碗', 1], ['ball', '球', 1], ['plant', '盆栽', 1], ['flowers', '花圃', 2], ['tree', '樹', 2], ['fence', '圍籬', 4], ['lamp', '路燈', 4],
  ['rug', '地墊', 1], ['toybox', '玩具箱', 2], ['cushion', '坐墊', 2], ['sofa', '沙發', 3], ['cattree', '貓跳台', 3], ['fishtank', '魚缸', 5], ['swing', '鞦韆', 6],
  ['shelf', '小書櫃', 2], ['balloons', '氣球', 3], ['tent', '帳篷', 4], ['pool', '戲水池', 5], ['piano', '小鋼琴', 8],
  ['mailbox', '信箱', 2], ['bench', '長椅', 3], ['clock', '落地鐘', 4], ['hammock', '吊床', 6], ['telescope', '望遠鏡', 7],
  /* 第二批：背景裝置 30 種、傢俱 30 種（petPropArt.ts） */
  ...PET_BG_DECOR_OPTIONS, ...PET_FURNITURE_OPTIONS] as const satisfies readonly PetOption[];
export type PetProp = (typeof PET_PROPS)[number][0];

/**
 * layout：玩家自己擺的位置（擺設 → 橫向位置 x，畫面寬 400）；沒設定的用預設位置。
 * far／ground／props／layout 是「戶外」；room 是「室內」；stay＝寵物待在哪（自己決定、固定室內、固定戶外）。
 * room、stay 由 normalizePet 補齊（舊資料的 far＝window 會搬進 room，並固定待在室內）。
 */
export type PetScene = { [K in PetSceneKey]: (typeof PET_SCENE_OPTIONS)[K][number][0] } & { props: PetProp[]; layout?: Partial<Record<PetProp, number>>; room?: PetRoom; stay?: PetStay };

/** 室內：牆面、地板、擺設與位置 */
export interface PetRoom { wall: PetRoomWall; ground: PetRoomGround; props: PetProp[]; layout?: Partial<Record<PetProp, number>> }
export const PET_ROOM_WALLS = [['cream', '奶油', 1], ['mint', '薄荷', 1], ['peach', '蜜桃', 2], ['sky', '天空', 2], ['stone', '石灰', 3]] as const satisfies readonly PetOption[];
export type PetRoomWall = (typeof PET_ROOM_WALLS)[number][0];
export const PET_ROOM_GROUNDS = [['wood', '木地板', 1], ['carpet', '地毯', 1], ['brick', '紅磚', 2]] as const satisfies readonly PetOption[];
export type PetRoomGround = (typeof PET_ROOM_GROUNDS)[number][0];
export const PET_STAY_OPTIONS = [['auto', '自己決定'], ['in', '待在室內'], ['out', '待在戶外']] as const;
export type PetStay = (typeof PET_STAY_OPTIONS)[number][0];
/** 戶外可選的遠景（「室內」改由室內空間負責；舊資料的 window 仍可讀） */
export const PET_YARD_FARS = PET_SCENE_OPTIONS.far.filter((o) => o[0] !== 'window');
export const DEFAULT_PET_ROOM: PetRoom = { wall: 'cream', ground: 'wood', props: ['bed', 'bowl', 'rug'] };

/** 可以自己移動位置的擺設（花圃、樹、圍籬等背景裝置與球位置固定；牆上的掛畫、掛鐘、相框牆可以移） */
export const PET_MOVABLE_PROPS: readonly PetProp[] = ['bed', 'bowl', 'plant', 'lamp', 'rug', 'toybox', 'cushion', 'sofa', 'cattree', 'fishtank', 'swing', 'shelf', 'balloons', 'tent', 'pool', 'piano', 'mailbox', 'bench', 'clock', 'hammock', 'telescope', ...PET_FURNITURE_OPTIONS.map((o) => o[0]), ...PET_WALL_DECOR];
/** 背景裝置（位置固定，畫在場景圖層）：舊的花圃、樹、圍籬＋第二批 30 種 */
export const PET_BG_PROPS: readonly PetProp[] = ['flowers', 'tree', 'fence', ...PET_BG_DECOR_OPTIONS.map((o) => o[0])];
export const PET_PROP_X_MIN = 20;
export const PET_PROP_X_MAX = 380;
/** 移動一次的距離 */
export const PET_PROP_STEP = 30;
/** 左移（dir＝-1）或右移一格，超出畫面時停在邊界 */
export function movePetProp(scene: PetScene, p: PetProp, dir: -1 | 1): PetScene {
  const x = Math.max(PET_PROP_X_MIN, Math.min(PET_PROP_X_MAX, petPropX(scene, p) + dir * PET_PROP_STEP));
  return { ...scene, layout: { ...scene.layout, [p]: x } };
}
const validPropX = (x: unknown) => Number.isInteger(x) && (x as number) >= PET_PROP_X_MIN && (x as number) <= PET_PROP_X_MAX;

export const DEFAULT_PET_PARTS: PetParts = { habit: 'cat', body: 'round', fur: 'tuft', ears: 'cat', extra: 'none', eyes: 'round', mouth: 'cat', tail: 'curl', pattern: 'belly', acc: 'sprout', color: 0 };
export const DEFAULT_PET_SCENE: PetScene = { time: 'auto', season: 'auto', weather: 'auto', far: 'hill', ground: 'grass', props: ['ball', 'plant'], room: DEFAULT_PET_ROOM, stay: 'auto' };

/** 台灣原生動物的「套用外型」（套用後仍可再改） */
export const PET_PRESETS: Partial<Record<PetHabit, Partial<PetParts>>> = {
  raptor: { ears: 'none', color: 9, pattern: 'spots', extra: 'none', tail: 'long', mouth: 'beak', eyes: 'round' },
  bird: { ears: 'none', color: 4, pattern: 'spots', extra: 'none', tail: 'long', mouth: 'beak', eyes: 'round' },
  hamster: { ears: 'bear', color: 1, pattern: 'belly', extra: 'none', tail: 'puff', mouth: 'cat', eyes: 'round' },
  rabbit: { ears: 'bunny', color: 7, pattern: 'belly', extra: 'none', tail: 'puff', mouth: 'cat', eyes: 'round' },
  dog: { ears: 'cat', color: 1, pattern: 'belly', extra: 'none', tail: 'curl', mouth: 'smile', eyes: 'round' },
  twbear: { ears: 'bear', color: 7, pattern: 'vmark', extra: 'none', tail: 'puff', mouth: 'smile', eyes: 'round' },
  leopardcat: { ears: 'cat', color: 1, pattern: 'spots', extra: 'none', tail: 'long', mouth: 'cat', eyes: 'round' },
  pangolin: { ears: 'none', color: 9, pattern: 'scales', extra: 'none', tail: 'long', mouth: 'smile', eyes: 'bean' },
  magpie: { ears: 'none', color: 8, pattern: 'belly', extra: 'none', tail: 'long', mouth: 'beak', eyes: 'sparkle' },
  macaque: { ears: 'bear', color: 4, pattern: 'belly', extra: 'none', tail: 'puff', mouth: 'smile', eyes: 'round' },
  deer: { ears: 'none', color: 9, pattern: 'spots', extra: 'antlers', tail: 'puff', mouth: 'smile', eyes: 'round' },
};

/** 套用預設外型：鎖住的選項（等級不夠）維持原本的選擇 */
export function applyPetPreset(parts: PetParts, level: number): PetParts {
  const preset = PET_PRESETS[parts.habit] ?? {};
  const out = { ...parts } as Record<string, unknown>;
  for (const [k, v] of Object.entries(preset)) {
    if (k === 'color' || isPetOptionUnlocked(k as PetPartKey, String(v), level)) out[k] = v;
  }
  return out as PetParts;
}

const optionOf = (list: readonly PetOption[], v: string) => list.find((o) => o[0] === v);
export const petOptionLevel = (key: PetPartKey, v: string): number | null => optionOf(PET_PART_OPTIONS[key], v)?.[2] ?? null;
export const isPetOptionUnlocked = (key: PetPartKey, v: string, level: number) => {
  const need = petOptionLevel(key, v);
  return need != null && level >= need;
};
/** 場景選項的解鎖等級（新場景：海邊、森林 Lv.3，街景 Lv.5；「室內」沿用舊的 window key） */
export const petSceneLevel = (key: PetSceneKey, v: string): number | null => optionOf(PET_SCENE_OPTIONS[key], v)?.[2] ?? null;
export const isPetSceneUnlocked = (key: PetSceneKey, v: string, level: number) => {
  const need = petSceneLevel(key, v);
  return need != null && level >= need;
};
/** 擺設能不能用：等級到了，或用小窩點數兌換過（owned，petShop.ts） */
export const isPetPropUnlocked = (p: string, level: number, owned?: Partial<Record<string, number>>) => {
  const o = optionOf(PET_PROPS, p);
  return !!o && (level >= o[2] || owned?.[p] != null);
};

/** 驗證寵物資料；回傳錯誤訊息，沒問題時 null。level＝目前推算的等級（未解鎖的選項不能選） */
export function checkPet(input: { name: string; parts: PetParts; scene: PetScene }, level: number, owned?: Partial<Record<string, number>>): string | null {
  const name = input.name.trim();
  if (!name) return '請幫寵物取名字';
  if ([...name].length > 12) return '名字最多 12 個字';
  for (const key of Object.keys(PET_PART_OPTIONS) as PetPartKey[]) {
    const v = (input.parts as Record<string, unknown>)[key];
    const need = typeof v === 'string' ? petOptionLevel(key, v) : null;
    if (need == null) return `${PET_PART_LABEL[key]}的選項不正確`;
    if (level < need) return `${PET_PART_LABEL[key]}「${optionOf(PET_PART_OPTIONS[key], v as string)![1]}」要 Lv.${need} 才能用`;
  }
  if (isPetPatternHidden(input.parts.habit, input.parts.pattern)) return `${PET_PART_LABEL.pattern}的選項不正確`;
  if (!Number.isInteger(input.parts.color) || input.parts.color < 0 || input.parts.color >= PET_COLOR_NAMES.length) return '顏色不正確';
  const ac = input.parts.accColor;
  if (ac != null && (!Number.isInteger(ac) || ac < 0 || ac >= PET_ACC_COLOR_NAMES.length)) return '配件顏色不正確';
  for (const key of Object.keys(PET_SCENE_OPTIONS) as PetSceneKey[]) {
    const v = (input.scene as Record<string, unknown>)[key];
    const o = typeof v === 'string' ? optionOf(PET_SCENE_OPTIONS[key], v) : undefined;
    if (!o) return `${PET_SCENE_LABEL[key]}的選項不正確`;
    if (level < o[2]) return `${PET_SCENE_LABEL[key]}「${o[1]}」要 Lv.${o[2]} 才能用`;
  }
  if (!Array.isArray(input.scene.props)) return '擺設不正確';
  for (const p of input.scene.props) {
    const o = optionOf(PET_PROPS, p);
    if (!o) return '擺設不正確';
    if (level < o[2] && owned?.[p] == null) return `擺設「${o[1]}」要 Lv.${o[2]} 才能用`;
  }
  const lay = input.scene.layout;
  if (lay != null) {
    if (typeof lay !== 'object' || Array.isArray(lay)) return '擺設位置不正確';
    for (const [k, x] of Object.entries(lay)) if (!PET_MOVABLE_PROPS.includes(k as PetProp) || !validPropX(x)) return '擺設位置不正確';
  }
  const st = input.scene.stay;
  if (st != null && !PET_STAY_OPTIONS.some((o) => o[0] === st)) return '寵物待的地方不正確';
  const rm = input.scene.room;
  if (rm != null) {
    if (typeof rm !== 'object' || Array.isArray(rm)) return '室內不正確';
    const w = optionOf(PET_ROOM_WALLS, rm.wall as string), g = optionOf(PET_ROOM_GROUNDS, rm.ground as string);
    if (!w) return '牆面的選項不正確';
    if (level < w[2]) return `牆面「${w[1]}」要 Lv.${w[2]} 才能用`;
    if (!g) return '室內地板的選項不正確';
    if (level < g[2]) return `室內地板「${g[1]}」要 Lv.${g[2]} 才能用`;
    if (!Array.isArray(rm.props)) return '室內擺設不正確';
    for (const p of rm.props) {
      const o = optionOf(PET_PROPS, p);
      if (!o) return '室內擺設不正確';
      if (level < o[2] && owned?.[p] == null) return `擺設「${o[1]}」要 Lv.${o[2]} 才能用`;
    }
    if (rm.layout != null) {
      if (typeof rm.layout !== 'object' || Array.isArray(rm.layout)) return '擺設位置不正確';
      for (const [k, x] of Object.entries(rm.layout)) if (!PET_MOVABLE_PROPS.includes(k as PetProp) || !validPropX(x)) return '擺設位置不正確';
    }
  }
  return null;
}

/** 戶外才有的擺設（室內舊資料搬家時不帶進去；搬到戶外時只帶這些） */
const OUTDOOR_ONLY: readonly string[] = ['flowers', 'tree', 'fence', 'lamp'];
const okLayout = (lay: unknown) => {
  if (!lay || typeof lay !== 'object' || Array.isArray(lay)) return undefined;
  const ok = Object.entries(lay).filter(([k, x]) => PET_MOVABLE_PROPS.includes(k as PetProp) && validPropX(x));
  return ok.length ? (Object.fromEntries(ok) as Partial<Record<PetProp, number>>) : undefined;
};
function normalizeRoom(raw: unknown): PetRoom | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = raw as Partial<PetRoom>;
  const room: PetRoom = {
    wall: optionOf(PET_ROOM_WALLS, x.wall as string) ? (x.wall as PetRoomWall) : 'cream',
    ground: optionOf(PET_ROOM_GROUNDS, x.ground as string) ? (x.ground as PetRoomGround) : 'wood',
    props: Array.isArray(x.props) ? x.props.filter((p) => optionOf(PET_PROPS, p)) : [...DEFAULT_PET_ROOM.props],
  };
  const lay = okLayout(x.layout);
  if (lay) room.layout = lay;
  return room;
}

/** 把舊資料或缺欄位的資料補成完整的寵物（未知值用預設） */
export function normalizePet(parts: Partial<PetParts> | undefined, scene: Partial<PetScene> | undefined): { parts: PetParts; scene: PetScene } {
  const p = { ...DEFAULT_PET_PARTS } as Record<string, unknown>;
  for (const key of Object.keys(PET_PART_OPTIONS) as PetPartKey[]) {
    const v = (parts as Record<string, unknown> | undefined)?.[key];
    if (typeof v === 'string' && optionOf(PET_PART_OPTIONS[key], v)) p[key] = v;
  }
  const c = parts?.color;
  if (Number.isInteger(c) && (c as number) >= 0 && (c as number) < PET_COLOR_NAMES.length) p.color = c;
  const ac = parts?.accColor;
  if (Number.isInteger(ac) && (ac as number) > 0 && (ac as number) < PET_ACC_COLOR_NAMES.length) p.accColor = ac;
  const sc = { ...DEFAULT_PET_SCENE } as Record<string, unknown>;
  for (const key of Object.keys(PET_SCENE_OPTIONS) as PetSceneKey[]) {
    const v = (scene as Record<string, unknown> | undefined)?.[key];
    if (typeof v === 'string' && optionOf(PET_SCENE_OPTIONS[key], v)) sc[key] = v;
  }
  if (Array.isArray(scene?.props)) sc.props = scene!.props.filter((x) => optionOf(PET_PROPS, x));
  const lay = okLayout(scene?.layout);
  if (lay) sc.layout = lay;
  /* 室內與待的地方：舊資料（沒有 room）——
     - 遠景是「室內」：原本的地板、擺設搬進室內，戶外用預設山丘，固定待在室內（看起來跟以前一樣）
     - 戶外場景：室內帶入同樣的傢俱（不含花圃、樹等戶外擺設），寵物自己決定進出 */
  const room = normalizeRoom(scene?.room);
  const stay = PET_STAY_OPTIONS.some((o) => o[0] === scene?.stay) ? (scene!.stay as PetStay) : null;
  if (room) { sc.room = room; sc.stay = stay ?? 'auto'; }
  else if (sc.far === 'window') {
    const props = sc.props as PetProp[];
    sc.room = { wall: 'cream', ground: optionOf(PET_ROOM_GROUNDS, sc.ground as string) ? sc.ground : 'wood', props: props.filter((x) => !OUTDOOR_ONLY.includes(x)), ...(lay ? { layout: lay } : {}) };
    sc.far = 'hill'; sc.ground = 'grass';
    sc.props = props.filter((x) => OUTDOOR_ONLY.includes(x) || x === 'ball');
    delete sc.layout;
    sc.stay = stay ?? 'in';
  } else {
    const props = (sc.props as PetProp[]).filter((x) => !OUTDOOR_ONLY.includes(x));
    sc.room = { wall: 'cream', ground: 'wood', props: props.length ? props : [...DEFAULT_PET_ROOM.props], ...(lay ? { layout: lay } : {}) };
    sc.stay = stay ?? 'auto';
  }
  return { parts: fixPetPattern(p as PetParts), scene: sc as PetScene };
}

// ── 狀態推算 ──────────────────────────────────────

export const PET_NEUTRAL = 70;
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export interface PetStatusInput {
  /** 倉管：有設安全存量的消耗品數、其中低於安全存量的數量、已過期仍有庫存的批次數；倉管停用或上鎖時 null */
  inventory: { tracked: number; low: number; expired: number } | null;
  /** 家庭計劃：本週（週一起）到今天為止的行程與待辦數、已完成數；逾期待辦數、3 天內到期未完成的待辦數；停用或上鎖時 null */
  plans: { weekTotal: number; weekDone: number; overdue: number; dueSoon: number } | null;
}

export interface PetStatus {
  /** 0–100；模組停用或上鎖時 null（以中性值參與分級） */
  full: number | null;
  mood: number | null;
  clean: number | null;
  /** 0 無精打采、1 普通、2 精神飽滿 */
  grade: 0 | 1 | 2;
}

/**
 * 寵物狀態（全家共同）：
 * 飽足＝100 − 60×低存量比例 − 8×過期批次；心情＝本週完成率（沒有項目時 70）；乾淨＝100 − 15×逾期待辦 − 5×3 天內到期
 */
export function petStatus(input: PetStatusInput): PetStatus {
  const inv = input.inventory;
  const full = inv ? clamp(100 - 60 * (inv.tracked ? inv.low / inv.tracked : 0) - 8 * inv.expired) : null;
  const pl = input.plans;
  const mood = pl ? (pl.weekTotal ? clamp((pl.weekDone / pl.weekTotal) * 100) : PET_NEUTRAL) : null;
  const clean = pl ? clamp(100 - 15 * pl.overdue - 5 * pl.dueSoon) : null;
  return { full, mood, clean, grade: petGrade({ full, mood, clean }) };
}

export function petGrade(s: { full: number | null; mood: number | null; clean: number | null }): 0 | 1 | 2 {
  const avg = ((s.full ?? PET_NEUTRAL) + (s.mood ?? PET_NEUTRAL) + (s.clean ?? PET_NEUTRAL)) / 3;
  return avg >= 67 ? 2 : avg >= 34 ? 1 : 0;
}

/** 畫圖用：null 換成中性值 */
export const petLook = (s: PetStatus) => ({ full: s.full ?? PET_NEUTRAL, mood: s.mood ?? PET_NEUTRAL, clean: s.clean ?? PET_NEUTRAL });

// ── 經驗值與等級 ──────────────────────────────────

export type PetChoreKind = 'todo' | 'purchase' | 'stock' | 'care' | 'reply' | 'ledger' | 'walk';
export const PET_EXP: Record<PetChoreKind, number> = { todo: 20, purchase: 20, care: 15, stock: 10, reply: 5, ledger: 5, walk: 0 };
export const PET_EXP_LABEL: Record<PetChoreKind, string> = { todo: '完成待辦', purchase: '完成採購', care: '記保養', stock: '整理庫存', reply: '回覆家人', ledger: '記帳', walk: '帶寵物散步' };
export const PET_DAILY_CAP = 200;
/** 散步：每 1,000 步 10 點，每天散步最多 30 點（算在每天 200 的上限內） */
export const PET_WALK_EXP_PER_1000 = 10;
export const PET_WALK_DAILY_CAP = 30;
export const PET_WALK_MAX_STEPS = 50000;
export const petWalkExp = (steps: number) => Math.floor(Math.max(0, steps) / 1000) * PET_WALK_EXP_PER_1000;

/** 散步紀錄的驗證（步數由手機計步器或 Health Connect 取得；只能記自己的） */
export function checkPetWalk(w: { steps: number; minutes: number; date: string; meters?: number }, today: string): string | null {
  if (!Number.isInteger(w.steps) || w.steps < 0 || w.steps > PET_WALK_MAX_STEPS) return '步數不正確';
  // issue 284：距離（公尺，選填；舊紀錄沒有）
  if (w.meters !== undefined && (!Number.isInteger(w.meters) || w.meters < 0 || w.meters > 100000)) return '距離不正確';
  if (!Number.isFinite(w.minutes) || w.minutes < 1 || w.minutes > 600) return '散步至少要 1 分鐘';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date) || w.date > today) return '日期不正確';
  return null;
}
export const PET_WEEK_BONUS = 50;

export interface PetChore {
  kind: PetChoreKind;
  /** 台北日期 YYYY-MM-DD */
  date: string;
  /** 參與者（協作：每位參與者都得全額） */
  members: string[];
  /** 防刷：同一個 key 同一天同一類只算一次（例：物品 id） */
  key: string;
  /** 指定經驗值（散步依步數）；未指定用 PET_EXP */
  exp?: number;
}

export interface PetWeek {
  /** 週一 */
  start: string;
  total: number;
  done: number;
}

/** 某天所屬那週的週一（台北日期） */
export function weekStartOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((d + 6) % 7));
}

export interface PetExp {
  total: number;
  /** 連續天數（到今天或昨天為止，至少做 1 件家事的連續日數） */
  streak: number;
  /** 本週做了哪些家事（類別 → 件數） */
  week: Partial<Record<PetChoreKind, number>>;
  weekCount: number;
}

/**
 * 某成員的經驗值：每件家事依類別給分（協作的參與者都得全額）、同 key 同天同類只算一次、
 * 連續天數加成 min(連續, 7)×5%、每天上限 200；全家當週完成率 ≥ 80% 每人 +50（只算已結束的週與本週）。
 */
export function petExp(chores: readonly PetChore[], member: string, weeks: readonly PetWeek[], today: string): PetExp {
  const byDay = new Map<string, number>();
  const walkDay = new Map<string, number>();
  const seen = new Set<string>();
  const thisWeek = weekStartOf(today);
  const week: Partial<Record<PetChoreKind, number>> = {};
  let weekCount = 0;
  for (const c of chores) {
    if (!c.members.includes(member) || c.date > today) continue;
    const k = `${c.date}|${c.kind}|${c.key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    let pts = c.exp ?? PET_EXP[c.kind];
    if (c.kind === 'walk') {
      const used = walkDay.get(c.date) ?? 0;
      pts = Math.max(0, Math.min(pts, PET_WALK_DAILY_CAP - used));
      walkDay.set(c.date, used + pts);
    }
    byDay.set(c.date, (byDay.get(c.date) ?? 0) + pts);
    if (c.date >= thisWeek) { week[c.kind] = (week[c.kind] ?? 0) + 1; weekCount++; }
  }
  let total = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of [...byDay.keys()].sort()) {
    run = prev && addDays(prev, 1) === day ? run + 1 : 1;
    prev = day;
    const base = byDay.get(day)!;
    total += Math.min(PET_DAILY_CAP, Math.round(base * (1 + Math.min(run, 7) * 0.05)));
  }
  for (const w of weeks) if (w.start <= thisWeek && w.total > 0 && w.done / w.total >= 0.8) total += PET_WEEK_BONUS;
  const streak = prev && (prev === today || addDays(prev, 1) === today) ? run : 0;
  return { total, streak, week, weekCount };
}

/** 升到下一級需要的經驗：80 + 20 × 目前等級 */
export const petExpToNext = (level: number) => 80 + 20 * level;

export const PET_STAGE_NAMES = ['幼體', '成長期', '成熟期'] as const;

export function petLevel(total: number): { level: number; stage: 0 | 1 | 2; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(total));
  while (rest >= petExpToNext(level)) { rest -= petExpToNext(level); level++; }
  return { level, stage: level >= 6 ? 2 : level >= 3 ? 1 : 0, into: rest, need: petExpToNext(level) };
}

// ── 其他 ──────────────────────────────────────────

export const PET_FOODS = [['onigiri', '飯糰'], ['fish', '小魚'], ['apple', '蘋果'], ['cookie', '餅乾'], ['milk', '牛奶']] as const;
export type PetFood = (typeof PET_FOODS)[number][0];

/** 最愛的食物：由寵物 id 推算（不存、不同步） */
export function petFavoriteFood(petId: string): PetFood {
  let h = 0;
  for (const ch of petId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PET_FOODS[h % PET_FOODS.length][0];
}

export const PET_BALLS = [['tennis', '網球', 1], ['soccer', '足球', 0.8], ['yarn', '毛線球', 0.25], ['beach', '沙灘球', 1.3], ['basket', '籃球', 1.05]] as const;
export type PetBall = (typeof PET_BALLS)[number][0];

/** 依現在時間的時段（台北）：5–7 清晨（只在「依現在時間」出現）、7–16 白天、16–19 黃昏、其他夜晚 */
export function petTimeOfDay(scene: Pick<PetScene, 'time'>, now: Date = new Date()): PetTime {
  if (scene.time !== 'auto') return scene.time;
  const h = new Date(now.getTime() + 8 * 3600000).getUTCHours();
  return h >= 5 && h < 7 ? 'dawn' : h >= 7 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night';
}

/** 寵物台詞（只描述狀態與建議，不用罪惡感字眼） */
export function petLine(s: PetStatus): string {
  const l = petLook(s);
  if (s.full != null && l.full < 30) return '肚子有點餓…家裡有東西快用完了，要不要看看採購清單？';
  if (s.clean != null && l.clean < 30) return '窩有點亂，待辦清一清就乾淨了。';
  if (s.mood != null && l.mood < 20) return '這週的計劃還沒完成幾件，一起加油好嗎？';
  return ['有點沒精神…家裡有幾件逾期的待辦，一起處理就會好起來。', '還不錯！有幾件待辦可以順手做。', '今天家裡很整齊，心情超好！'][s.grade];
}

/** 寵物頁開場台詞：只有語氣，不說原因（原因留給玩家猜） */
export function petMoodLine(s: PetStatus): string {
  return ['嗚…（垂著頭，好像有心事）', '（歪著頭看你，好像想說什麼）', '今天心情超好！'][s.grade];
}
/** 今天頁的一句話：只透露大概的樣子，不說原因（讓玩家點進去看） */
export function petTeaser(s: PetStatus): string {
  return ['看起來悶悶的，去看看牠怎麼了。', '好像在等你，過去看看吧。', '精神很好，過去打個招呼！'][s.grade];
}

// ── 動作（舞台用；按鈕與台詞也從這裡來） ──────────────────

/** [動作, 名稱, 秒數, 台詞] */
export type PetMotion = readonly [string, string, number, string?];

export const PET_MOTIONS: readonly PetMotion[] = [
  ['look', '看看四周', 1.6], ['wag', '搖尾巴', 1.6], ['walk', '走動', 2.4], ['run', '小跑步', 2.2], ['hop', '跳一下', 0.7], ['wave', '揮手', 1.6], ['dance', '跳舞', 3],
  ['stretch', '伸懶腰', 1.6], ['spin', '開心轉圈', 1], ['yawn', '打哈欠', 1.8], ['rumble', '肚子咕嚕', 1.6], ['shake', '抖灰塵', 1.2],
];

/**
 * 狀態的對應動作（舞台待機時依主要表情穿插；表情一變也會先做一次）：台詞只描述樣子，不說原因。
 * 普通沒有額外動作；病倒時躺著不動。
 */
export const PET_FACE_MOTIONS: Record<PetFace, readonly PetMotion[]> = {
  happy: [['bounce', '蹦蹦跳', 1.6, '（開心得蹦蹦跳）'], ['hum', '哼歌', 2.4, '（哼著歌，搖頭晃腦）']],
  ok: [],
  hungry: [['lick', '舔嘴巴', 2, '（盯著飯碗，舔舔嘴巴）'], ['rumble', '肚子咕嚕', 1.6]],
  dirty: [['scratch', '抓癢', 1.8, '（抓抓抓，好像哪裡癢癢的）'], ['shake', '抖灰塵', 1.2]],
  sleepy: [['doze', '打瞌睡', 3, '（頭一點一點的…又驚醒）'], ['yawn', '打哈欠', 1.8]],
  bored: [['sigh', '嘆氣', 2.2, '唉～'], ['kick', '撥地板', 2.2, '（用腳撥著地板發呆）']],
  sick: [['shiver', '發抖', 2.2, '（縮成一團，有點發抖）'], ['sneeze', '打噴嚏', 1.6, '哈啾！']],
  down: [],
};

/** 參考真實動物的習性動作（含台灣原生動物） */
export const PET_HABIT_MOTIONS: Record<PetHabit, readonly PetMotion[]> = {
  cat: [['puff', '炸毛', 2, '嚇一跳！貓咪受驚時會弓背、全身的毛豎起來、尾巴變粗'], ['knead', '踩踩', 2.2, '踩踩～（貓咪放鬆時會踩奶）'], ['groom', '舔毛洗臉', 2.2, '舔舔手、洗洗臉，保持乾淨'], ['slowblink', '慢眨眼', 1.8, '慢慢眨眼＝貓咪說「我信任你」'], ['loaf', '母雞蹲', 2.4, '把手收起來蹲成一顆吐司']],
  dog: [['tuck', '夾尾巴', 2.4, '夾著尾巴、耳朵往後貼：狗狗覺得不安或做錯事時會這樣'], ['playbow', '邀玩伸展', 1.6, '前低後高，是狗狗邀你一起玩'], ['rollover', '翻肚', 1.4, '翻肚肚！只對信任的人這樣'], ['pant', '吐舌喘氣', 2, '哈哈哈～開心到吐舌頭'], ['headtilt', '歪頭', 1.6, '嗯？你剛剛說什麼？']],
  rabbit: [['binky', '空中扭身跳', 1, '開心到在空中扭身（兔子的 binky）'], ['nose', '動鼻子', 1.8, '鼻子動個不停，正在聞味道'], ['thump', '跺腳', 1.4, '跺腳提醒大家注意'], ['flop', '側躺放鬆', 2.6, '突然倒下＝非常放鬆']],
  hamster: [['stuff', '塞頰囊', 2, '把食物塞進臉頰，存起來慢慢吃'], ['wash', '洗臉', 2, '用小手搓搓臉'], ['freeze', '定格', 1.4, '！（聽到聲音先定住）']],
  bird: [['preen', '理羽毛', 2.2, '整理羽毛中'], ['bob', '點頭', 1.6, '點點頭，心情不錯'], ['sing', '唱歌', 2.2, '啾啾～唱首歌給你聽'], ['flutter', '拍翅膀', 1.4, '拍拍翅膀伸展一下']],
  raptor: [['preen', '理羽毛', 2.2, '猛禽很愛整理羽毛，飛行才會又穩又安靜'], ['flutter', '展翅', 1.4, '張開大翅膀！台灣的大冠鷲常在天上盤旋'], ['slowblink', '慢眨眼', 1.8, '貓頭鷹的眼睛不能轉，所以要轉頭看四周'], ['bob', '點頭', 1.6, '上下點頭是在估算距離']],
  twbear: [['standup', '站起來張望', 2, '台灣黑熊會站起來，看得更遠'], ['backscratch', '磨背抓癢', 2.2, '在樹幹上磨背抓癢，好舒服'], ['sniff', '聞聞味道', 1.8, '黑熊嗅覺很好；胸前的白色 V 字叫「月牙」']],
  leopardcat: [['puff', '炸毛', 2, '受到驚嚇時背毛豎起、尾巴蓬起來，讓自己看起來更大'], ['stalk', '伏低潛行', 2.4, '石虎是台灣僅存的原生貓科動物，耳後有白斑'], ['pounce', '撲擊', 1.2, '看準了…撲！'], ['groom', '舔毛洗臉', 2.2, '石虎也很愛乾淨']],
  pangolin: [['curl', '捲成球', 2.4, '穿山甲遇到危險會捲成一顆球'], ['dig', '挖土', 2, '用前腳挖土找螞蟻'], ['tongue', '伸舌頭吃螞蟻', 1.6, '舌頭比身體還長，專吃螞蟻和白蟻']],
  magpie: [['tailflick', '甩長尾巴', 1.6, '台灣藍鵲是台灣特有種，尾巴又長又漂亮'], ['callout', '嘎嘎叫', 1.4, '藍鵲會全家一起照顧幼鳥，跟你們家一樣'], ['hopping', '跳跳走', 2, '在地上跳著走']],
  macaque: [['scratchhead', '抓頭', 1.8, '嗯…想一想'], ['swing', '盪來盪去', 2.2, '台灣獼猴是台灣唯一的原生猴子'], ['pick', '幫忙理毛', 2.2, '互相理毛是獼猴表達感情的方式']],
  deer: [['graze', '低頭吃草', 2.4, '梅花鹿夏天身上的白點像梅花'], ['prance', '彈跳', 1.4, '四隻腳一起彈起來'], ['earflick', '動耳朵', 1.4, '耳朵轉來轉去聽聲音']],
};

/** 互動台詞（互動不影響狀態、不同步） */
export function petInteractLine(kind: 'pat' | 'tickle' | 'five' | 'bath' | 'ball' | 'feed', opt: { food?: PetFood; favorite?: boolean; full?: number | null } = {}): string {
  if (kind === 'feed') {
    const n = PET_FOODS.find((f) => f[0] === opt.food)?.[1] ?? '點心';
    if (opt.favorite) return `是${n}！最喜歡了！`;
    if (opt.full != null && opt.full < 50) return `謝謝你的${n}！不過家裡庫存有點少，記得看看快用完的東西喔。`;
    return `${n}好好吃，謝謝你～`;
  }
  return { pat: '被摸頭了，好舒服～', tickle: '哈哈哈好癢！不要戳肚子啦～', five: '耶！擊掌！', bath: '洗澡澡～泡泡好多！', ball: '接球！再一次再一次！' }[kind];
}
