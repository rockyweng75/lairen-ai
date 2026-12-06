import { petCardSvg, petThumbSvg, type PetParts, type PetScene, type PetTime } from '@home/shared';
import { useMemo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { petColors } from '../../theme/tokens';

/** 靜態寵物小窩（今天頁卡片）：背景＋擺設＋寵物，4:3 */
export function PetSceneImage({ id, parts, scene, look, stage, time, height }: { id: string; parts: PetParts; scene: PetScene; look: { full: number; mood: number; clean: number }; stage: number; time: PetTime; height: number }) {
  const xml = useMemo(() => petCardSvg(parts, scene, { ...look, stage }, time, petColors, `c${id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}`), [id, parts, scene, look, stage, time]);
  return (
    <View style={{ height, aspectRatio: 4 / 3, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
}

/** 只有寵物的縮圖（家人的寵物、選項預覽） */
export function PetThumb({ id, parts, look, stage, size }: { id: string; parts: PetParts; look: { full: number; mood: number; clean: number }; stage: number; size: number }) {
  const xml = useMemo(() => petThumbSvg(parts, { ...look, stage }, petColors, `t${id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}`), [id, parts, look, stage]);
  return (
    <View style={{ width: size, height: size * 0.925 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
}
