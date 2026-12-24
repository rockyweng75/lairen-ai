/**
 * 寵物的個性與親近的家人（issue 201）：全部由資料推算、不存，所有裝置一致。
 * 個性影響待機動作的比例，以及生活節奏的範圍（petRhythm：餐數、洗澡、多久沒人理會無聊）；不影響照顧效果。純函式。
 */
import type { PetCare } from './petVitals';

export type PetPersona = 'clingy' | 'independent' | 'greedy' | 'active' | 'sleepy' | 'curious' | 'shy' | 'showoff';
/** [個性, 名稱, 一句描述（只描述樣子）]；前 5 種是 issue 201 的原始個性（順序不可變，舊寵物的個性才不會變） */
export const PET_PERSONAS: ReadonlyArray<readonly [PetPersona, string, string]> = [
  ['clingy', '黏人', '常常湊過來討摸，看到人就搖尾巴'],
  ['independent', '獨立', '喜歡自己到處逛、理理毛'],
  ['greedy', '貪吃', '老是盯著飯碗，舔舔嘴巴'],
  ['active', '好動', '精力旺盛，跑跑跳跳停不下來'],
  ['sleepy', '愛睡', '動不動就打個盹、伸懶腰'],
  ['curious', '好奇', '什麼都想聞一聞，歪著頭研究半天'],
  ['shy', '害羞', '躲在角落偷偷看，被看到就低下頭'],
  ['showoff', '愛現', '最愛打扮，轉個圈要大家看牠'],
];
const OLD_COUNT = 5;

/**
 * 由寵物 id 推算（與最愛的食物用不同的雜湊，兩者不會綁在一起）。
 * 從 5 種擴充為 8 種時：5/8 的寵物維持原本的個性，其餘平均分到新的 3 種，8 種機率相同。
 */
export function petPersona(petId: string): PetPersona {
  let h = 2166136261;
  for (const ch of petId) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const extra = PET_PERSONAS.length - OLD_COUNT;
  const keep = Math.imul(h ^ (h >>> 13), 2246822519) >>> 0;
  if (keep % PET_PERSONAS.length < OLD_COUNT) return PET_PERSONAS[h % OLD_COUNT][0];
  return PET_PERSONAS[OLD_COUNT + ((keep >>> 8) % extra)][0];
}
export const petPersonaInfo = (p: PetPersona) => PET_PERSONAS.find((x) => x[0] === p)!;

/** [動作, 名稱, 秒數, 動作細節（台詞，只描述樣子）]；都是所有物種都能做的動作 */
export type PetPersonaMotion = readonly [string, string, number, string];

/** 個性的待機動作與動作細節：同一個動作，不同個性做起來不一樣 */
export const PET_PERSONA_MOTIONS: Record<PetPersona, readonly PetPersonaMotion[]> = {
  clingy: [['wave', '揮手討抱', 1.6, '（看到你就舉起手，想要抱抱）'], ['wag', '搖尾巴跟著', 1.6, '（尾巴搖個不停，一直黏在你旁邊）'], ['bounce', '撲過來', 1.6, '（蹦蹦跳跳地湊到你面前）'], ['slowblink', '撒嬌眨眼', 1.8, '（眨眨眼睛，偷偷看你有沒有在看牠）']],
  independent: [['walk', '巡邏', 2.4, '（自顧自地踱步，巡視自己的地盤）'], ['stretch', '慢慢伸展', 1.6, '（不疾不徐地伸個懶腰）'], ['look', '遠遠觀察', 1.6, '（站得遠遠的，冷靜地觀察四周）'], ['gazeout', '望著遠方', 2.6, '（望著遠方發呆，好像在想事情）']],
  greedy: [['lick', '舔嘴巴', 2, '（一想到吃的就舔舔嘴巴）'], ['rumble', '肚子咕嚕', 1.6, '（肚子咕嚕咕嚕叫，摸摸肚皮）'], ['sniff', '聞香味', 1.8, '（鼻子動個不停，好像聞到點心的味道）'], ['stuff', '偷藏點心', 2, '（把撿到的東西塞進嘴裡，臉頰鼓鼓的）']],
  active: [['run', '衝刺', 2.2, '（咻地一聲衝到另一邊）'], ['hop', '原地跳', 0.7, '（跳得好高，停不下來）'], ['dance', '跳舞', 3, '（跟著自己的節奏扭來扭去）'], ['spin', '轉圈圈', 1, '（追著自己的尾巴轉圈圈）']],
  sleepy: [['yawn', '打大哈欠', 1.8, '（啊～打了一個好大的哈欠）'], ['doze', '站著打盹', 3, '（站著站著頭就一點一點的）'], ['stretch', '睡醒伸懶腰', 1.6, '（伸個懶腰，還是好想睡）'], ['sprawl', '攤平', 2.6, '（整隻攤平在地上，懶得動）']],
  curious: [['sniff', '東聞西聞', 1.8, '（這是什麼？聞一聞再說）'], ['headtilt', '歪頭研究', 1.6, '（歪著頭，研究得好認真）'], ['freeze', '豎耳定格', 1.4, '（聽到聲音，耳朵一豎定在原地）'], ['scratchhead', '想不通', 1.8, '（抓抓頭，好像想不通）']],
  shy: [['tuck', '退到角落', 2.4, '（被看到了，小步小步退到旁邊）'], ['look', '偷偷看', 1.6, '（從角落探出頭，偷偷看你一眼）'], ['kick', '撥地板', 2.2, '（低著頭用腳撥地板，不好意思看你）'], ['slowblink', '害羞眨眼', 1.8, '（臉紅紅的，慢慢眨了眨眼）']],
  showoff: [['spin', '轉圈展示', 1, '（轉一圈，讓大家看看今天的打扮）'], ['dance', '表演', 3, '（來一段表演，自己還很陶醉）'], ['wave', '跟觀眾揮手', 1.6, '（對著大家揮手，像明星一樣）'], ['hum', '哼歌擺姿勢', 2.4, '（哼著歌擺好姿勢，等你拍照）']],
};

/** 個性的待機動作（舞台待機時多穿插這些；與 PET_PERSONA_MOTIONS 相同的動作） */
export const PET_PERSONA_IDLE: Record<PetPersona, readonly string[]> = Object.fromEntries(
  (Object.keys(PET_PERSONA_MOTIONS) as PetPersona[]).map((p) => [p, PET_PERSONA_MOTIONS[p].map((m) => m[0])]),
) as unknown as Record<PetPersona, readonly string[]>;

/** 個性喜愛的項目：配件（戴上時會開心）與擺設（待機時常走過去） */
export interface PetPersonaFavorites { acc: readonly string[]; props: readonly string[] }
export const PET_PERSONA_FAVORITES: Record<PetPersona, PetPersonaFavorites> = {
  clingy: { acc: ['bow', 'heartlocket', 'heartfloat', 'bunnyband', 'heartglasses'], props: ['cushion', 'sofa', 'bed'] },
  independent: { acc: ['sunglasses', 'cowboy', 'feather', 'cape', 'eyepatch'], props: ['tent', 'telescope', 'bench'] },
  greedy: { acc: ['chefhat', 'pudding', 'strawberry', 'bib', 'cherry'], props: ['bowl', 'fishtank', 'toybox'] },
  active: { acc: ['cap', 'headband', 'medal', 'goggles', 'propeller'], props: ['ball', 'swing', 'pool'] },
  sleepy: { acc: ['nightcap', 'beanie', 'cloud', 'scarf', 'egg'], props: ['bed', 'hammock', 'rug'] },
  curious: { acc: ['glasses', 'monocle', 'helmet', 'graduation', 'squareglasses'], props: ['telescope', 'shelf', 'mailbox'] },
  shy: { acc: ['hairbow', 'flowercrown', 'mask', 'bucket', 'clover'], props: ['tent', 'plant', 'rug'] },
  showoff: { acc: ['crown', 'tiara', 'tophat', 'pearls', 'halo', 'starglasses'], props: ['piano', 'balloons', 'lamp'] },
};

/** 戴上最愛的配件時說的話（依個性；name＝配件名稱） */
const LIKE_ACC: Record<PetPersona, (name: string) => string> = {
  clingy: (n) => `戴著${n}，你要一直看著我喔～`,
  independent: (n) => `哼，${n}…還不錯啦。`,
  greedy: (n) => `${n}看起來好好吃！`,
  active: (n) => `戴上${n}，跑起來更快了！`,
  sleepy: (n) => `${n}軟軟的…好想睡…`,
  curious: (n) => `${n}！這是什麼？好想研究一下！`,
  shy: (n) => `${n}…好、好看嗎？`,
  showoff: (n) => `快看我的${n}！是不是最閃亮的？`,
};
/** 走到最愛的擺設旁邊時說的話（name＝擺設名稱） */
const LIKE_PROP: Record<PetPersona, (name: string) => string> = {
  clingy: (n) => `一起來${n}這邊嘛～`,
  independent: (n) => `${n}是我的地盤。`,
  greedy: (n) => `${n}那邊好像有吃的…`,
  active: (n) => `去${n}玩！`,
  sleepy: (n) => `${n}…最適合睡覺了…`,
  curious: (n) => `${n}裡面有什麼呢？`,
  shy: (n) => `躲在${n}旁邊比較安心…`,
  showoff: (n) => `${n}前面最適合拍照了！`,
};
export const petPersonaLikeAcc = (p: PetPersona, name: string) => LIKE_ACC[p](name);
export const petPersonaLikeProp = (p: PetPersona, name: string) => LIKE_PROP[p](name);
export const petPersonaLovesAcc = (p: PetPersona, acc: string) => PET_PERSONA_FAVORITES[p].acc.includes(acc);

export const PET_CLOSE_DAYS = 14;

/**
 * 親近的家人：近 14 天照顧最多次的成員；同樣多時取最近照顧的那位。沒有照顧紀錄時 null。
 */
export function petCloseMember(cares: ReadonlyArray<PetCare & { createdBy?: string | null }>, nowIso: string): string | null {
  const from = Date.parse(nowIso) - PET_CLOSE_DAYS * 86400000;
  const n = new Map<string, { c: number; last: string }>();
  for (const c of cares) {
    if (!c.createdBy || Date.parse(c.at) < from || c.at > nowIso) continue;
    const x = n.get(c.createdBy) ?? { c: 0, last: '' };
    n.set(c.createdBy, { c: x.c + 1, last: c.at > x.last ? c.at : x.last });
  }
  let best: string | null = null, bc = 0, bl = '';
  for (const [m, x] of n) if (x.c > bc || (x.c === bc && x.last > bl)) { best = m; bc = x.c; bl = x.last; }
  return best;
}
