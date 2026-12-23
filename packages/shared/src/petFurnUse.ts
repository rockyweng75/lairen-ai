/**
 * 傢俱的專屬動作：寵物待機時偶爾走到場景裡的傢俱旁邊使用（坐沙發、泡浴缸、盪鞦韆、敲小鼓…）。
 * 只在這台裝置播放：不寫照顧紀錄、不影響生理需求（例如自動餵食器只是叼一口的樣子，不算餵食）。純資料。
 *
 * motion：所有物種都能做的待機動作；dy：坐上去的高度（負數＝往上）；
 * fx：額外的動態（rock 搖、sway 盪、bounce 彈跳、bob 一上一下、slide 溜下來、tunnel 鑽過去）；spawn：飄出的小特效
 * spot：side＝站在傢俱旁邊、面向它（看電視、彈琴、吹電風扇…不會擋住傢俱）；沒有＝坐上去或待在裡面
 * profile：用側面圖做（臉朝向傢俱：低頭吃、抬腳彈琴、敲鼓、歪頭看電視；溜滑梯沿滑道往下溜）
 */
import type { PetProp } from './pet';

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
  toybox: u('hop', 2.2, '（在玩具箱裡翻找玩具）', 0, undefined, 'sparkle'),
  fishtank: u('gazeout', 3, '（盯著魚缸裡游來游去的魚）'),
  swing: u('wag', 3.6, '（盪鞦韆，好開心）', -30, 'sway'),
  shelf: u('sniff', 2.4, '（翻翻小書櫃的書）'),
  balloons: u('hop', 2, '（跳起來想抓氣球）'),
  tent: u('slowblink', 3, '（躲進帳篷，探出頭來）'),
  pool: u('shake', 2.4, '（在戲水池裡踩水）', 12, undefined, 'drop'),
  piano: u('hum', 3, '（踩著琴鍵叮叮咚咚）', 0, undefined, 'note'),
  mailbox: u('sniff', 2.2, '（聞聞信箱有沒有信）'),
  bench: u('look', 3.2, '（坐在長椅上看風景）', -18),
  clock: u('headtilt', 2.4, '（聽落地鐘滴答滴答）'),
  hammock: u('doze', 4.5, '（躺在吊床上晃呀晃）', -26, 'sway', 'z'),
  telescope: u('headtilt', 2.6, '（湊到望遠鏡前看遠方）'),
  doghouse: u('doze', 3.6, '（趴在狗屋門口休息）', 0, undefined, 'z'),
  scratcher: u('kick', 2.4, '（在貓抓板上磨爪子）'),
  feeder: u('stuff', 2.2, '（從自動餵食器叼一口）', 0, undefined, 'heart'),
  waterer: u('lick', 2.2, '（在飲水機前喝幾口水）', 0, undefined, 'drop'),
  desk: u('scratchhead', 2.6, '（趴在書桌旁，好像在想事情）'),
  chair: u('look', 3, '（跳上椅子坐好）', -22),
  table: u('sniff', 2.2, '（聞聞小圓桌上有什麼）'),
  floorlamp: u('slowblink', 2.6, '（在立燈下瞇著眼）'),
  tv: u('headtilt', 3.2, '（盯著電視看得入迷）'),
  fridge: u('sniff', 2.4, '（守在冰箱前面等點心）'),
  bathtub: u('slowblink', 4, '（泡在浴缸裡，好舒服）', -8, undefined, 'bubble'),
  wardrobe: u('spin', 1.8, '（在衣櫃前轉一圈，挑衣服）'),
  rocker: u('doze', 4, '（坐在搖椅上晃呀晃）', -20, 'rock', 'z'),
  beanbag: u('sprawl', 3.4, '（陷進懶骨頭裡）', -10),
  cradle: u('doze', 4, '（蜷在搖籃裡）', -14, 'rock', 'z'),
  birdcage: u('headtilt', 2.4, '（對著鳥籠歪頭）'),
  cactus: u('freeze', 1.6, '（聞仙人掌，被扎了一下！）'),
  globe: u('look', 2.4, '（轉轉地球儀）'),
  easel: u('wave', 2.4, '（在畫架前揮揮手，像在畫畫）', 0, undefined, 'sparkle'),
  guitar: u('hum', 3, '（撥撥吉他弦）', 0, undefined, 'note'),
  drum: u('bounce', 2.4, '（咚咚咚敲小鼓）', 0, undefined, 'note'),
  radio: u('dance', 3, '（跟著收音機跳舞）', 0, undefined, 'note'),
  fan: u('slowblink', 3, '（對著電風扇吹涼風）'),
  heater: u('slowblink', 3.2, '（靠在暖爐旁取暖）'),
  parasol: u('sprawl', 3.2, '（躲在海灘傘下乘涼）'),
  picnic: u('stuff', 2.6, '（在野餐墊上吃點心）', 0, undefined, 'heart'),
  slide: u('hop', 3, '（咻～溜下滑梯）', -36, 'slide'),
  seesaw: u('hop', 3, '（在翹翹板上一上一下）', -10, 'bob'),
  tunnel: u('sniff', 2.6, '（鑽進寵物隧道又鑽出來）', 0, 'tunnel'),
  trampoline: u('hop', 4.2, '（在彈跳床上跳好高）', -14, 'bounce'),
};

/** 站在旁邊用的傢俱：看、聽、玩、取暖（站到中間會把傢俱整個擋住） */
export const PET_FURN_SIDE: readonly PetProp[] = ['fishtank', 'shelf', 'balloons', 'piano', 'mailbox', 'clock', 'telescope', 'feeder', 'waterer', 'desk', 'table', 'floorlamp', 'tv', 'fridge', 'wardrobe', 'birdcage', 'cactus', 'globe', 'easel', 'guitar', 'drum', 'radio', 'fan', 'heater'];

/** 用側面圖做的傢俱：要面對傢俱做事的（正面朝鏡頭看起來像背對傢俱）；氣球、衣櫃、收音機、立燈是跳、轉圈、跳舞、瞇眼，維持正面 */
export const PET_FURN_PROFILE: readonly PetProp[] = ['fishtank', 'shelf', 'piano', 'mailbox', 'clock', 'telescope', 'feeder', 'waterer', 'desk', 'table', 'tv', 'fridge', 'birdcage', 'cactus', 'globe', 'easel', 'guitar', 'drum', 'fan', 'heater', 'slide'];

export const PET_FURN_USES: Partial<Record<PetProp, PetFurnUse>> = Object.fromEntries(
  Object.entries(USES).map(([k, v]) => [k, { ...v, ...(PET_FURN_SIDE.includes(k as PetProp) ? { spot: 'side' as const } : {}), ...(PET_FURN_PROFILE.includes(k as PetProp) ? { profile: true as const } : {}) }]),
);

/** 場景裡擺了、而且有專屬動作的傢俱 */
export const petFurnUsable = (props: readonly string[]): PetProp[] => props.filter((p) => !!PET_FURN_USES[p as PetProp]) as PetProp[];
