import { petCardSvg, petThumbSvg, type PetEyeMode, type PetFace, type PetParts, type PetScene, type PetTime } from '@home/shared';

/** 外觀狀態：三項數值＋主要表情（face 沒給時依數值推算） */
export type PetLook = { full: number; mood: number; clean: number; face?: PetFace };
import { useMemo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { petColors } from '../../../theme/tokens';
import { usePetScene } from './weather';

/** 靜態寵物小窩（今天頁卡片）：背景＋擺設＋寵物，4:3 */
export function PetSceneImage({ id, parts, scene: picked, look, stage, time, height, emote = true, dy = 0, petId }: { id: string; parts: PetParts; scene: PetScene; look: PetLook; stage: number; time: PetTime; height: number; emote?: boolean; dy?: number; /** 給了就畫寵物現在待的空間（室內／戶外） */ petId?: string }) {
  // issue 197 天氣「跟著現在」換成實際天氣、季節跟著月份
  const { scene } = usePetScene(picked, { petId });
  const xml = useMemo(() => petCardSvg(parts, scene, { ...look, stage }, time, petColors, `c${id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}`, emote, dy), [id, parts, scene, look, stage, time, emote, dy]);
  return (
    <View style={{ height, aspectRatio: 4 / 3, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
}

/** 只有寵物的縮圖（家人的寵物、選項預覽）；emote＝頭上顯示心情小圖示（家人的寵物） */
export function PetThumb({ id, parts, look, stage, size, eyes = 'open', emote = false }: { id: string; parts: PetParts; look: PetLook; stage: number; size: number; eyes?: PetEyeMode; emote?: boolean }) {
  const xml = useMemo(() => petThumbSvg(parts, { ...look, stage }, petColors, `t${id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}`, eyes, emote), [id, parts, look, stage, eyes, emote]);
  return (
    <View style={{ width: size, height: size * 0.925 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
}
