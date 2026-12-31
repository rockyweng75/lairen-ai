import { PET_FURN_USES, PET_FURN_HABITS, PET_FURN_TRICKS, PET_BALLS, PET_FACE_MOTIONS, PET_HABIT_MOTIONS, PET_MOTIONS, PET_WEATHER_MOTIONS, PET_PERSONA_IDLE, PET_PERSONA_MOTIONS, PET_PERSONA_FAVORITES, PET_PART_OPTIONS, PET_PROPS, petPersonaLikeAcc, petPersonaLikeProp, petFavoriteFood, petPersona, type PetPersona, type PetFace, type PetParts, type PetScene, type PetWeatherMood, type PetReactKind, type PetRoutine, type PetFestival } from '@home/shared';
import { petColors } from '../../../theme/tokens';
import liveArt from './petLiveArt.json';
import { PET_STAGE_HTML } from './stageHtml';

/** 舞台的初始資料（寵物、背景、外觀狀態）；互動與動作只在這台裝置播放、不同步 */
export interface PetStageInit {
  petId: string;
  parts: PetParts;
  scene: PetScene;
  /** face＝主要表情（有生理需求時由 petFace 算好；沒有時舞台依三項狀態推算） */
  look: { full: number; mood: number; clean: number; face?: PetFace };
  stage: number;
  sound: boolean;
  skin: number;
  reduced?: boolean;
  /** 帶寵物出門：只畫寵物、背景透明（疊在相機畫面上） */
  ar?: boolean;
  /** issue 197 現在適用的天氣動作情境（petWeatherMoods）；scene 要先經 resolvePetScene 換成實際天氣 */
  weatherMoods?: PetWeatherMood[];
  /** issue 198 今天是紀念日（頭上小圖示改蛋糕） */
  anniv?: boolean;
  /** issue 206 作息（勿擾時段睡覺、中午打瞌睡） */
  routine?: PetRoutine;
  /** issue 207 節日擺設 */
  festival?: PetFestival | null;
}

export type PetStageCmd =
  /** go＝換了室內／戶外時播走出去、走進來（goLine＝邊走邊說的話） */
  | { type: 'update'; parts?: PetParts; scene?: PetScene; look?: PetStageInit['look']; stage?: number; chirp?: boolean; habits?: unknown; favorite?: string; weatherMoods?: PetWeatherMood[]; anniv?: boolean; routine?: PetRoutine; festival?: PetFestival | null; go?: boolean; goLine?: string; /** 換了家（去朋友家、回家） */ goHome?: boolean }
  | { type: 'motion'; name: string }
  /** 走到傢俱旁邊使用（PET_FURN_USES） */
  | { type: 'furn'; k: string }
  /** issue 199 家事的即時反應 */
  | { type: 'react'; kind: PetReactKind }
  /** issue 201 親近的家人摸完頭：蹭一蹭、翻肚 */
  | { type: 'snuggle' }
  | { type: 'game'; kind?: PetGameKind; off?: boolean }
  /** issue 200 串門子：家人的寵物來玩（off＝送回家） */
  | { type: 'friend'; off?: boolean; parts?: PetParts; look?: PetStageInit['look']; stage?: number; name?: string }
  | { type: 'interact'; kind: PetInteractKind; food?: string; ball?: string }
  /** 結束進行中的手指互動（餵食、玩球收回；洗澡、擊掌直接結束），不會送 interacted */
  | { type: 'cancel'; now?: boolean }
  /** issue 284 背景散步中：寵物在舞台上原地走路 */
  | { type: 'stroll'; on: boolean }
  /** issue 174-B 帶出門：原地播走路（遠的用跑）sec 秒，面向 dir（1＝右）；位置由 App 移動 */
  | { type: 'walkTo'; dir: 1 | -1; sec: number; run?: boolean }
  /** issue 174-C：帶出門丟球時叼著球（走過去、走回來由 App 控制） */
  | { type: 'carry'; on: boolean }
  /** 白點示範摸頭或搔癢（寵物先坐好） */
  | { type: 'tutorial'; kind: 'pat' | 'tickle' }
  | { type: 'sleep'; on: boolean }
  /** from＝進化前的階段（舞台先換回舊外型再播進化） */
  | { type: 'celebrate'; kind: 'level' | 'evolve' | 'anniv'; stage?: number; from?: number }
  | { type: 'sound'; on: boolean }
  | { type: 'skin'; skin: number };

export type PetInteractKind = 'pat' | 'tickle' | 'five' | 'feed' | 'bath' | 'ball';
/** 舞台事件：interacted＝手指互動完成（照顧紀錄在這時才記）；busy＝互動開始／結束（null）；grab＝手指按住寵物或互動中（暫停外層捲動）；haptic＝請 App 震動 */
export type PetStageEvent =
  | { type: 'ready' }
  | { type: 'say'; text: string }
  | { type: 'hint'; text: string }
  /** issue 208 小遊戲結束（cancel＝中途結束） */
  | { type: 'game'; kind: PetGameKind; found?: boolean; tries?: number; score?: number; cancel?: boolean }
  | { type: 'sleep'; on: boolean }
  | { type: 'interacted'; kind: PetInteractKind }
  | { type: 'busy'; kind: PetInteractKind | null }
  | { type: 'grab'; on: boolean }
  /** 點了傢俱，寵物走過去使用 */
  | { type: 'furn'; k: string }
  | { type: 'haptic'; kind: PetHapticKind };
export type PetGameKind = 'seek' | 'catch';
export type PetHapticKind = 'light' | 'medium' | 'heavy' | 'success';

export interface PetStageHandle { send(cmd: PetStageCmd): void }
export interface PetStageProps { init: PetStageInit; onEvent?: (e: PetStageEvent) => void; testID?: string; /** issue 211 螢幕閱讀器讀的狀態 */ accessibilityLabel?: string }

/** 個性喜愛的項目 → 舞台用的台詞表（配件 id → 台詞、擺設 id → 台詞） */
export function personaFavLines(p: PetPersona): { acc: Record<string, string>; props: Record<string, string> } {
  const f = PET_PERSONA_FAVORITES[p];
  const accName = (k: string) => PET_PART_OPTIONS.acc.find((o) => o[0] === k)?.[1] ?? k;
  const propName = (k: string) => PET_PROPS.find((o) => o[0] === k)?.[1] ?? k;
  return {
    acc: Object.fromEntries(f.acc.map((k) => [k, petPersonaLikeAcc(p, accName(k))])),
    props: Object.fromEntries(f.props.map((k) => [k, petPersonaLikeProp(p, propName(k))])),
  };
}

/** 現畫的寵物要的繪圖程式（私有，建置時才有；scripts/gen-pet-art.js）。沒有就是空字串，舞台改用 SVG 畫 */
export function petLiveArt(habit: string, art: { files: Record<string, string>; of: Record<string, string[]> } = liveArt): string {
  const need = Object.prototype.hasOwnProperty.call(art.of, habit) ? art.of[habit] : [];
  return need.map((f) => art.files[f]).join('\n');
}
/** 換成別種動物、朋友來玩時，把還沒給過的繪圖程式跟指令一起送進舞台 */
export function petArtSender(first: string, all?: Parameters<typeof petLiveArt>[1]): (cmd: PetStageCmd) => PetStageCmd & { art?: string } {
  const sent = new Set([first]);
  return (cmd) => {
    const habit = (cmd.type === 'update' || cmd.type === 'friend') ? cmd.parts?.habit : undefined;
    if (!habit || sent.has(habit)) return cmd;
    sent.add(habit); const art = petLiveArt(habit, all); return art ? { ...cmd, art } : cmd;
  };
}
/** 手機的舞台用這個網址當來源（不會真的連線）：有來源才能把畫好的動作存在裝置上 */
export const PET_STAGE_ORIGIN = 'https://pet.invalid/';

/** 注入顏色（tokens）、初始資料與繪圖程式後的舞台 HTML */
export function stageHtml(init: PetStageInit): string {
  const persona = petPersona(init.petId);
  const data = { ...init, motions: PET_MOTIONS, faceMotions: PET_FACE_MOTIONS, habits: PET_HABIT_MOTIONS[init.parts.habit], favorite: petFavoriteFood(init.petId), balls: PET_BALLS, weatherMotions: PET_WEATHER_MOTIONS, personaIdle: PET_PERSONA_IDLE[persona], personaMotions: PET_PERSONA_MOTIONS[persona], personaFav: personaFavLines(persona), furnUses: PET_FURN_USES, furnHabits: PET_FURN_HABITS, furnTricks: PET_FURN_TRICKS };
  // </script> 不可能出現在資料裡（都是選項值），仍保險起見跳脫 <
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
  // 用函式取代：繪圖程式裡有 $，直接給字串會被當成取代的記號
  return PET_STAGE_HTML.replace('__PET_COLORS__', () => json(petColors)).replace('__PET_INIT__', () => json(data)).replace('__PET_ART__', () => petLiveArt(init.parts.habit));
}

export function parseStageEvent(raw: unknown): PetStageEvent | null {
  try {
    const e = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return e && typeof e.type === 'string' ? (e as PetStageEvent) : null;
  } catch {
    return null;
  }
}
