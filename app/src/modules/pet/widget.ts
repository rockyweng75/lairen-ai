import { PET_FACE_LABEL, petThumbSvg, petVitalsLook } from '@home/shared';
import { petColors } from '../../theme/tokens';
import { isModuleOn } from '../../data/modules';
import type { SyncState } from '../../data/sync';
import { LOCKED_WIDGET_TEXT } from '../../data/widgets';
import { petViews, petVitalsOf } from './data';

/** off 寵物模組停用、locked 上鎖、none 還沒領養、dead 過世、alive 在家 */
export interface WidgetPet { kind: 'off' | 'locked' | 'none' | 'dead' | 'alive'; name: string; text: string; svg: string }

export const PET_WIDGET = 'PetStatus';
export const PET_WIDGET_OFF: WidgetPet = { kind: 'off', name: '', text: '寵物模組未啟用', svg: '' };

/** 寵物狀態小工具（issue 210）：自己的寵物，依生理狀態的表情與一句話 */
export function petWidgetView(s: SyncState, meId: string | null, nowIso: string, lockedModules: readonly string[] = []): WidgetPet {
  if (!isModuleOn(s, 'pet')) return PET_WIDGET_OFF;
  if (lockedModules.includes('pet')) return { kind: 'locked', name: '', text: LOCKED_WIDGET_TEXT, svg: '' };
  const today = new Date(Date.parse(nowIso) + 8 * 3600000).toISOString().slice(0, 10);
  const mine = meId ? petViews(s, today).find((p) => p.id === meId) : undefined;
  if (!mine) return { kind: 'none', name: '電子寵物', text: '領養一隻寵物', svg: '' };
  const v = petVitalsOf(s, mine.id, nowIso);
  if (!v || v.phase === 'dead') return { kind: 'dead', name: mine.name, text: `${mine.name}已經離開了`, svg: '' };
  const look = petVitalsLook(v);
  const text = v.phase === 'down' ? '病倒了，快來照顧' : PET_FACE_LABEL[look.face ?? 'ok'];
  return { kind: 'alive', name: mine.name, text, svg: petThumbSvg(mine.parts, { ...look, stage: mine.level.stage }, petColors, 'w', 'open', true) };
}
