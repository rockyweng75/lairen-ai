/**
 * 傢俱的專屬動作：寵物待機時偶爾走到場景裡的傢俱旁邊使用（坐沙發、泡浴缸、盪鞦韆、敲小鼓…）。
 * 只在這台裝置播放：不寫照顧紀錄、不影響生理需求（例如自動餵食器只是叼一口的樣子，不算餵食）。純資料。
 *
 * motion：所有物種都能做的待機動作；dy：坐上去的高度（負數＝往上）；
 * fx：額外的動態（rock 搖、sway 盪、bounce 彈跳、bob 一上一下、slide 溜下來、tunnel 鑽過去）；spawn：飄出的小特效
 * spot：side＝站在傢俱旁邊、面向它（看電視、彈琴、吹電風扇…不會擋住傢俱）；沒有＝坐上去或待在裡面
 * profile：用側面圖做（臉朝向傢俱：低頭吃、抬腳彈琴、敲鼓、歪頭看電視；溜滑梯沿滑道往下溜）
 */
import type { PetParts, PetProp } from './pet';

export type PetFurnFx = 'rock' | 'sway' | 'bounce' | 'bob' | 'slide' | 'tunnel';
export type PetFurnSpawn = 'note' | 'bubble' | 'z' | 'heart' | 'sparkle' | 'drop';
export interface PetFurnUse { motion: string; sec: number; line: string; dy: number; fx?: PetFurnFx; spawn?: PetFurnSpawn; spot?: 'side'; profile?: true }

/** 所有物種都能做的待機動作（給測試檢查用） */
export const PET_FURN_MOTIONS = ['look', 'wag', 'hop', 'wave', 'dance', 'stretch', 'spin', 'yawn', 'shake', 'bounce', 'doze', 'hum', 'kick', 'lick', 'sigh', 'sniff', 'headtilt', 'slowblink', 'sprawl', 'gazeout', 'scratchhead', 'freeze', 'stuff'] as const;

const u = (motion: string, sec: number, line: string, dy = 0, fx?: PetFurnFx, spawn?: PetFurnSpawn): PetFurnUse => ({ motion, sec, line, dy, ...(fx ? { fx } : {}), ...(spawn ? { spawn } : {}) });

const USES: Partial<Record<PetProp, PetFurnUse>> = {
  rug: u('sprawl', 3, '（在地墊上攤平滾一滾）'),
  cushion: u('slowblink', 3.2, '（坐上坐墊，瞇起眼睛）', -6),
  sofa: u('doze', 4, '（窩在沙發上打盹）', -16, undefined, 'z'),
  cattree: u('look', 3, '（爬上貓跳台東張西望）', -40),
  toybox: u('hop', 2.6, '（在玩具箱裡翻找，把玩具丟得到處都是）'),
  fishtank: u('gazeout', 3, '（盯著魚缸裡游來游去的魚）'),
  swing: u('wag', 3.6, '（盪鞦韆，好開心）', -30, 'sway'),
  shelf: u('sniff', 2.4, '（翻翻小書櫃的書）'),
  balloons: u('wag', 2.8, '（跳起來想抓氣球）'),
  tent: u('slowblink', 3, '（躲進帳篷，探出頭來）'),
  pool: u('shake', 2.4, '（在戲水池裡踩水）', 12, undefined, 'drop'),
  piano: u('hum', 3, '（踩著琴鍵叮叮咚咚）', 0, undefined, 'note'),
  mailbox: u('sniff', 2.6, '（聞聞信箱有沒有信）'),
  bench: u('look', 3.2, '（坐在長椅上看風景）', -12),
  clock: u('headtilt', 2.4, '（聽落地鐘滴答滴答）'),
  hammock: u('doze', 4.5, '（躺進吊床裡晃呀晃）', -30, 'sway', 'z'),
  telescope: u('headtilt', 2.8, '（湊到望遠鏡前看遠方，看到星星了！）'),
  doghouse: u('doze', 3.6, '（趴在狗屋門口休息）', 0, undefined, 'z'),
  scratcher: u('kick', 2.8, '（在貓抓板上磨爪子）'),
  feeder: u('stuff', 2.2, '（從自動餵食器叼一口）', 0, undefined, 'heart'),
  waterer: u('lick', 2.2, '（在飲水機前喝幾口水）', 0, undefined, 'drop'),
  desk: u('scratchhead', 2.6, '（趴在書桌旁，好像在想事情）'),
  chair: u('look', 3, '（跳上椅子坐好）', -25),
  table: u('sniff', 2.2, '（聞聞小圓桌上有什麼）'),
  floorlamp: u('slowblink', 3, '（伸爪撥立燈的拉繩，燈一亮一暗）'),
  tv: u('headtilt', 3.2, '（盯著電視看得入迷）'),
  fridge: u('sniff', 2.4, '（守在冰箱前面等點心）'),
  bathtub: u('slowblink', 4, '（泡在浴缸裡，好舒服）', -8, undefined, 'bubble'),
  wardrobe: u('sniff', 2.8, '（扒開衣櫃門，探頭進去翻衣服）'),
  rocker: u('doze', 4, '（坐進搖椅裡晃呀晃，打起瞌睡）', -26, 'rock', 'z'),
  beanbag: u('sprawl', 3.4, '（陷進懶骨頭裡）', -10),
  cradle: u('doze', 4, '（蜷在搖籃裡）', -14, 'rock', 'z'),
  birdcage: u('headtilt', 2.4, '（對著鳥籠歪頭）'),
  cactus: u('freeze', 1.6, '（聞仙人掌，被扎了一下！）'),
  globe: u('look', 2.4, '（轉轉地球儀）'),
  easel: u('wave', 2.4, '（在畫架前揮揮手，像在畫畫）', 0, undefined, 'sparkle'),
  guitar: u('wag', 3, '（跳上吉他亂踩，叮叮噹噹）'),
  drum: u('wag', 3, '（跳上小鼓，咚咚咚踩出聲音）', -25),
  radio: u('dance', 3, '（跟著收音機跳舞）', 0, undefined, 'note'),
  fan: u('slowblink', 3, '（對著電風扇吹涼風）'),
  heater: u('doze', 4, '（趴在暖爐旁取暖，舒服得睡著了）', 0, undefined, 'z'),
  parasol: u('sprawl', 3.2, '（躲在海灘傘下乘涼）'),
  picnic: u('stuff', 2.6, '（在野餐墊上吃點心）', 0, undefined, 'heart'),
  slide: u('hop', 3, '（咻～溜下滑梯）', -36, 'slide'),
  seesaw: u('hop', 3, '（在翹翹板上一上一下）', -10, 'bob'),
  tunnel: u('sniff', 2.6, '（鑽進寵物隧道又鑽出來）', 0, 'tunnel'),
  trampoline: u('hop', 4.2, '（在彈跳床上跳好高）', -14, 'bounce'),
};

/** 站在旁邊用的傢俱：看、聽、玩、取暖（站到中間會把傢俱整個擋住） */
export const PET_FURN_SIDE: readonly PetProp[] = ['fishtank', 'shelf', 'balloons', 'piano', 'mailbox', 'clock', 'telescope', 'feeder', 'waterer', 'desk', 'table', 'floorlamp', 'tv', 'fridge', 'wardrobe', 'birdcage', 'scratcher', 'cactus', 'globe', 'easel', 'radio', 'fan', 'heater'];

/** 用側面圖做的傢俱：要面對傢俱做事的（正面朝鏡頭看起來像背對傢俱）；氣球、衣櫃、收音機、立燈是跳、轉圈、跳舞、瞇眼，維持正面 */
export const PET_FURN_PROFILE: readonly PetProp[] = ['fishtank', 'shelf', 'balloons', 'floorlamp', 'piano', 'mailbox', 'clock', 'telescope', 'feeder', 'waterer', 'desk', 'table', 'tv', 'fridge', 'wardrobe', 'birdcage', 'scratcher', 'cactus', 'globe', 'easel', 'fan', 'slide'];

export const PET_FURN_USES: Partial<Record<PetProp, PetFurnUse>> = Object.fromEntries(
  Object.entries(USES).map(([k, v]) => [k, { ...v, ...(PET_FURN_SIDE.includes(k as PetProp) ? { spot: 'side' as const } : {}), ...(PET_FURN_PROFILE.includes(k as PetProp) ? { profile: true as const } : {}) }]),
);

/** 場景裡擺了、而且有專屬動作的傢俱 */
export const petFurnUsable = (props: readonly string[]): PetProp[] => props.filter((p) => !!PET_FURN_USES[p as PetProp]) as PetProp[];

/**
 * 每種動物用傢俱的差異（只在這台裝置播放）。
 * mount：上下傢俱的方式（leap 貓科蓄力一躍、bound 狗與鹿助跑跳、hop 兔子連跳兩下、scramble 倉鼠手腳並用爬、fly 鳥飛上去、climb 獼猴攀上去、waddle 穿山甲慢慢爬、lumber 熊笨重地爬）；
 * water：戲水池、浴缸的態度（hate 不情願：待得短、耳朵往後、出來猛甩；love 喜歡：待得久、狂濺水；bathe 鳥拍翅膀洗澡；dip 普通）；
 * bounce：彈跳床、鞦韆的幅度倍數；lines：這種動物用某件傢俱時改說的話
 */
export type PetMountStyle = 'leap' | 'bound' | 'hop' | 'scramble' | 'fly' | 'climb' | 'waddle' | 'lumber';
export interface PetFurnHabit { mount: PetMountStyle; water: 'hate' | 'love' | 'bathe' | 'dip'; bounce: number; lines: Partial<Record<PetProp, string>> }
const fh = (mount: PetMountStyle, water: PetFurnHabit['water'], bounce: number, lines: PetFurnHabit['lines'] = {}): PetFurnHabit => ({ mount, water, bounce, lines });
export const PET_FURN_HABITS: Readonly<Record<PetParts['habit'], PetFurnHabit>> = {
  cat: fh('leap', 'hate', 1, { bathtub: '（不情願地泡進浴缸，耳朵都往後了）', pool: '（小心翼翼地踩水，一臉嫌棄）', scratcher: '（在貓抓板上用力磨爪子，好過癮）', cattree: '（輕輕一躍就上了貓跳台）', toybox: '（鑽進玩具箱裡只露出耳朵）', cushion: '（在坐墊上踩踩，再坐下來）' }),
  leopardcat: fh('leap', 'dip', 1.1, { cattree: '（三兩下就跳上貓跳台頂端）', pool: '（伸爪撥水，好像在抓魚）', scratcher: '（在貓抓板上磨爪子）' }),
  dog: fh('bound', 'love', 1, { pool: '（衝進戲水池，水花四濺！）', bathtub: '（在浴缸裡開心地撲水）', scratcher: '（用前腳扒扒貓抓板，好像也挺好玩）', doghouse: '（鑽進狗屋，滿足地趴下）', sofa: '（跳上沙發翻肚子躺）' }),
  rabbit: fh('hop', 'hate', 1.25, { trampoline: '（在彈跳床上蹦蹦跳，扭腰飛跳）', tunnel: '（咻地鑽過隧道，兔子最愛）', pool: '（坐在池裡，耳朵垂下來，不太開心）', bathtub: '（縮在浴缸裡，好想出去）' }),
  hamster: fh('scramble', 'hate', 0.6, { toybox: '（在玩具箱裡挖呀挖）', tunnel: '（鑽隧道！倉鼠的最愛）', pool: '（在池子裡洗洗臉就想出來）', bathtub: '（扒著浴缸邊緣探頭）', cattree: '（手腳並用爬上貓跳台）' }),
  bird: fh('fly', 'bathe', 0.8, { pool: '（在水裡拍翅膀洗澡）', bathtub: '（站在浴缸裡拍翅膀洗澡）', swing: '（停在鞦韆上晃呀晃）', cattree: '（飛到貓跳台最上面）', birdcage: '（對著鳥籠裡的朋友唱歌）' }),
  magpie: fh('fly', 'bathe', 0.9, { pool: '（在水裡拍翅膀洗澡）', swing: '（停在鞦韆上，尾巴一翹一翹）', cattree: '（飛上貓跳台頂端張望）', mailbox: '（好奇地啄啄信箱）' }),
  raptor: fh('fly', 'bathe', 0.8, { cattree: '（展翅飛上貓跳台，居高臨下）', telescope: '（眼力好，不用望遠鏡也看得到）', pool: '（在水裡展翅洗澡）' }),
  twbear: fh('lumber', 'love', 0.7, { hammock: '（重重地躺上吊床，晃得好大）', pool: '（坐進戲水池，水都溢出來了）', fridge: '（守在冰箱前面聞蜂蜜的味道）', trampoline: '（在彈跳床上咚咚跳，床都凹下去了）' }),
  pangolin: fh('waddle', 'dip', 0.6, { tunnel: '（慢慢鑽進隧道，像回到洞裡）', toybox: '（捲成一球窩在玩具箱裡）', trampoline: '（小小地跳，鱗片沙沙響）' }),
  macaque: fh('climb', 'love', 1.3, { swing: '（抓著繩子盪得好高）', cattree: '（手腳並用爬上貓跳台）', fridge: '（試著打開冰箱找吃的）', tv: '（盯著電視，還伸手去摸）' }),
  deer: fh('bound', 'dip', 1.15, { trampoline: '（輕盈地跳得好高）', pool: '（低頭喝戲水池的水）' }),
};
/** 這種動物用這件傢俱時說的話（有專屬台詞用專屬的） */
export const petFurnLine = (habit: PetParts['habit'], k: PetProp): string | undefined => PET_FURN_HABITS[habit]?.lines[k] ?? PET_FURN_USES[k]?.line;

/**
 * 傢俱的小把戲（只在這台裝置播放；用傢俱時依機率挑一種，沒挑中就照原本的用法）：
 * rear 站起來探頭（前腳搭在傢俱上）；paw 伸前腳去按、去撥；top 跳到傢俱上面走來走去（dy＝落腳高度、dx＝來回走的範圍），
 * always＝每次都這樣用（例如平放的吉他一定跳上去踩）；drop＝走著走著不小心弄掉的東西（書、杯子、筆，從傢俱邊緣掉到地上）；who＝只有這些上下方式的動物會做（跳不上去的就不做）
 */
export type PetFurnTrickKind = 'rear' | 'paw' | 'top';
export interface PetFurnTrick { kind: PetFurnTrickKind; line: string; dy?: number; dx?: number; drop?: 'book' | 'cup' | 'pen'; who?: readonly PetMountStyle[]; keys?: true; always?: true }
const JUMPERS: readonly PetMountStyle[] = ['leap', 'bound', 'hop', 'fly', 'climb'];
const HIGH: readonly PetMountStyle[] = ['leap', 'fly', 'climb'];
export const PET_FURN_TRICKS: Readonly<Partial<Record<PetProp, readonly PetFurnTrick[]>>> = {
  fishtank: [
    { kind: 'rear', line: '（站起來貼在魚缸上，鼻子和前腳都壓在玻璃上）' },
    /* 只有鳥會停到魚缸蓋上 */
    { kind: 'top', dy: -62, dx: 10, line: '（停在魚缸蓋上往下看，想啄魚）', who: ['fly'] },
  ],
  piano: [
    { kind: 'paw', line: '（伸出前腳按琴鍵，叮—咚—）', keys: true },
    { kind: 'top', dy: -21, dx: 22, line: '（跳上琴鍵亂踩，叮叮咚咚咚！）', who: JUMPERS, keys: true },
  ],
  shelf: [
    { kind: 'rear', line: '（站起來翻翻書櫃上的書）' },
    { kind: 'top', dy: -65, dx: 12, drop: 'book', line: '（跳上書櫃頂，不小心把書弄掉了！）', who: HIGH },
  ],
  desk: [{ kind: 'top', dy: -43, dx: 24, drop: 'pen', line: '（跳上書桌，把筆撥到地上）', who: JUMPERS }],
  table: [{ kind: 'top', dy: -37, dx: 12, drop: 'cup', line: '（跳上小圓桌，杯子掉下去了！）', who: JUMPERS }],
  fridge: [
    { kind: 'rear', line: '（站起來扒冰箱門，想要點心）' },
    { kind: 'top', dy: -65, dx: 4, line: '（爬上冰箱頂，居高臨下）', who: HIGH },
  ],
  tv: [{ kind: 'rear', line: '（站起來伸爪摸電視螢幕）' }],
  birdcage: [{ kind: 'rear', line: '（站起來湊近鳥籠，小鳥嚇得飛來飛去）' }],
  clock: [{ kind: 'paw', line: '（伸爪撥落地鐘的鐘擺）' }],
  globe: [{ kind: 'paw', line: '（用前腳把地球儀轉得飛快）' }],
  /* 信箱在柱子上、衣櫃門要扒開：每次都站起來 */
  /* 鳥會飛：直接停到燈罩、信箱頂上（排在前面，先被挑到）；其他動物站起來搆 */
  floorlamp: [
    { kind: 'top', dy: -87, dx: 0, always: true, who: ['fly'], line: '（停在燈罩上啄一啄，燈一亮一暗）' },
    { kind: 'rear', always: true, line: '（站起來撥立燈的拉繩，燈一亮一暗）' },
  ],
  mailbox: [
    { kind: 'top', dy: -63, dx: 0, always: true, who: ['fly'], line: '（停在信箱頂上，歪頭往投信口裡看）' },
    { kind: 'rear', always: true, line: '（站起來湊到信箱前聞聞有沒有信）' },
  ],
  wardrobe: [{ kind: 'rear', always: true, line: '（扒開衣櫃門，探頭進去翻衣服）' }],
  /* 吉他平放在地上：每隻動物都跳上去來回亂踩，每一步都叮噹響 */
  guitar: [{ kind: 'top', dy: -11, dx: 26, keys: true, always: true, line: '（跳上吉他亂踩，叮叮噹噹）' }],
};
/** 這種動物能做的小把戲 */
export const petFurnTricks = (habit: PetParts['habit'], k: PetProp): readonly PetFurnTrick[] => (PET_FURN_TRICKS[k] || []).filter((tr) => !tr.who || tr.who.includes(PET_FURN_HABITS[habit]?.mount ?? 'bound'));
