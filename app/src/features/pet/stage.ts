import { PET_BALLS, PET_FACE_MOTIONS, PET_HABIT_MOTIONS, PET_MOTIONS, petFavoriteFood, type PetFace, type PetParts, type PetScene } from '@home/shared';
import { petColors } from '../../theme/tokens';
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
}

export type PetStageCmd =
  | { type: 'update'; parts?: PetParts; scene?: PetScene; look?: PetStageInit['look']; stage?: number; chirp?: boolean; habits?: unknown; favorite?: string }
  | { type: 'motion'; name: string }
  | { type: 'interact'; kind: 'pat' | 'tickle' | 'five' | 'feed' | 'bath' | 'ball'; food?: string; ball?: string }
  | { type: 'sleep'; on: boolean }
  | { type: 'celebrate'; kind: 'level' | 'evolve'; stage?: number }
  | { type: 'sound'; on: boolean }
  | { type: 'skin'; skin: number };

export type PetStageEvent = { type: 'ready' } | { type: 'say'; text: string } | { type: 'sleep'; on: boolean } | { type: 'interacted'; kind: string };

export interface PetStageHandle { send(cmd: PetStageCmd): void }
export interface PetStageProps { init: PetStageInit; onEvent?: (e: PetStageEvent) => void; testID?: string }

/** 注入顏色（tokens）與初始資料後的舞台 HTML */
export function stageHtml(init: PetStageInit): string {
  const data = { ...init, motions: PET_MOTIONS, faceMotions: PET_FACE_MOTIONS, habits: PET_HABIT_MOTIONS[init.parts.habit], favorite: petFavoriteFood(init.petId), balls: PET_BALLS };
  // </script> 不可能出現在資料裡（都是選項值），仍保險起見跳脫 <
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
  return PET_STAGE_HTML.replace('__PET_COLORS__', json(petColors)).replace('__PET_INIT__', json(data));
}

export function parseStageEvent(raw: unknown): PetStageEvent | null {
  try {
    const e = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return e && typeof e.type === 'string' ? (e as PetStageEvent) : null;
  } catch {
    return null;
  }
}
