import { PET_BALLS, PET_FOODS, petBallSvg, petFoodSvg, petHandSvg, type PetBall, type PetFood, type PetMotion } from '@home/shared';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Icon, type IconName } from '../../../components/Icon';
import { useTheme } from '../../../theme';
import { petColors } from '../../../theme/tokens';

/**
 * 寵物互動的遊戲式操作列（issue 147）：上排分頁圖示、下排道具托盤；字只留圖示下的小標籤。
 * 點食物就餵、點球就丟；寵物的狀態由舞台上的行為呈現，這裡不顯示數值。
 * 互動改用手指操作（issue 156）：進行中的那一格變「結束」（再按一次收手），其他格暫停。
 */
export type PetAction = 'pat' | 'tickle' | 'five' | 'bath';
type Tab = 'play' | 'food' | 'ball' | 'move';

const HAND: Record<PetAction, [string, string, string]> = {
  // [手勢, 標籤, viewBox]
  pat: ['pat', '摸頭', '-44 -42 100 60'],
  tickle: ['poke', '搔癢', '-4 -22 66 44'],
  five: ['open', '擊掌', '-30 -44 54 78'],
  bath: ['sponge', '洗澡', '-20 -20 76 40'],
};

function Art({ xml, viewBox, size }: { xml: string; viewBox: string; size: number }) {
  return <SvgXml xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${xml}</svg>`} width={size} height={size} />;
}

export function PetActionBar({ favorite, skin, sleeping, sound, motions, busyKey, onCancel, onDemo, onAction, onFeed, onBall, onMotion, onSleep, onSound, onSkin, onCamera }: {
  favorite: PetFood; skin: number; sleeping: boolean; sound: boolean; motions: readonly PetMotion[];
  /** 進行中的手指互動是哪一格（pat、food-fish、ball-tennis…）；null＝沒有 */
  busyKey: string | null; onCancel: () => void;
  /** 白點示範摸頭、搔癢 */
  onDemo: (k: 'pat' | 'tickle') => void;
  onAction: (a: PetAction) => void; onFeed: (f: PetFood) => void; onBall: (b: PetBall) => void; onMotion: (m: string) => void;
  onSleep: () => void; onSound: (on: boolean) => void; onSkin: (i: number) => void;
  /** 帶出門（相機）；看家人的寵物時沒有 */
  onCamera?: () => void;
}) {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('play');
  const tabs: Array<[Tab, string, string]> = [
    ['play', '互動', `<g transform="translate(0,2)">${petHandSvg('open', skin, petColors)}</g>`],
    ['food', '餵食', petFoodSvg(favorite, 0, 'tabfood', petColors)],
    ['ball', '玩球', petBallSvg('tennis', petColors)],
  ];
  const tile = (key: string, label: string, art: React.ReactNode, onPress: () => void, badge?: IconName, selected?: boolean) => {
    const active = busyKey === key, paused = !!busyKey && !active;
    if (active) { label = '結束'; onPress = onCancel; selected = true; }
    return (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={active ? `結束${key.startsWith('food') ? '餵食' : key.startsWith('ball') ? '玩球' : HAND[key as PetAction]?.[1] ?? ''}` : label}
      accessibilityState={{ disabled: paused }} disabled={paused} onPress={onPress} testID={`pet-${key}`}
      style={({ pressed }) => ({ width: 60, alignItems: 'center', gap: 2, opacity: paused ? 0.4 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
      <View style={{ width: 54, height: 54, borderRadius: t.radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? t.accentTint : t.c.surface, borderWidth: 2, borderColor: selected ? t.accent : t.c.border }}>
        {art}
        {badge ? <View style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.warning }}><Icon name={badge} size={13} color={t.c.onAccent} /></View> : null}
      </View>
      <Text style={[t.type.micro, { color: active ? t.accent : t.c.ink2 }]} numberOfLines={1}>{label}</Text>
    </Pressable>
    );
  };
  const pill = (key: string, label: string, onPress: () => void) => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ disabled: !!busyKey }} disabled={!!busyKey} onPress={onPress} testID={`pet-${key}`}
      style={({ pressed }) => ({ paddingHorizontal: t.space[3], height: 40, borderRadius: t.radius.pill, justifyContent: 'center', alignSelf: 'center', backgroundColor: t.c.surface, borderWidth: 2, borderColor: t.c.border, opacity: busyKey ? 0.4 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] })}>
      <Text style={[t.type.control, { color: t.c.ink }]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ backgroundColor: t.c.surfaceSubtle, borderRadius: t.radius.xl, padding: t.space[3], gap: t.space[3] }} testID="pet-actions">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityRole="tablist">
        {tabs.map(([k, label, xml]) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} testID={`pet-tab-${k}`}
            style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === k ? t.c.surface : 'transparent', borderWidth: 2, borderColor: tab === k ? t.accent : 'transparent' }}>
            <Art xml={xml} viewBox={k === 'play' ? '-30 -44 54 78' : '-16 -18 32 34'} size={24} />
          </Pressable>
        ))}
        <Pressable accessibilityRole="tab" accessibilityLabel="動作" accessibilityState={{ selected: tab === 'move' }} onPress={() => setTab('move')} testID="pet-tab-move"
          style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === 'move' ? t.c.surface : 'transparent', borderWidth: 2, borderColor: tab === 'move' ? t.accent : 'transparent' }}>
          <Icon name="walk" size={24} color={tab === 'move' ? t.accent : t.c.ink2} />
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel={sleeping ? '叫醒' : '睡覺'} accessibilityState={{ selected: sleeping }} onPress={onSleep} testID="pet-sleep"
          style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: sleeping ? t.accent : t.c.surface }}>
          <Icon name={sleeping ? 'sun' : 'moon'} size={20} color={sleeping ? t.c.onAccent : t.c.ink2} />
        </Pressable>
        {onCamera ? (
          <Pressable accessibilityRole="button" accessibilityLabel="帶出門" onPress={onCamera} testID="pet-ar-open"
            style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface }}>
            <Icon name="camera" size={20} color={t.c.ink2} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="switch" accessibilityLabel="音效" accessibilityState={{ checked: sound }} onPress={() => onSound(!sound)} testID="pet-sound"
          style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface }}>
          <Icon name={sound ? 'volume' : 'mute'} size={20} color={t.c.ink2} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2], paddingTop: 6, paddingRight: 6 }}>
        {tab === 'play' ? (
          <>
            {(Object.keys(HAND) as PetAction[]).map((a) => tile(a, HAND[a][1], <Art xml={petHandSvg(HAND[a][0], skin, petColors)} viewBox={HAND[a][2]} size={36} />, () => onAction(a)))}
            {pill('demo-pat', '示範摸頭', () => onDemo('pat'))}
            {pill('demo-tickle', '示範搔癢', () => onDemo('tickle'))}
            <View style={{ justifyContent: 'center', gap: 6, paddingLeft: t.space[2] }} accessibilityRole="radiogroup" accessibilityLabel="手的膚色">
              {[0, 1, 2].map((i) => (
                <Pressable key={i} accessibilityRole="radio" accessibilityLabel={['淺膚色', '中膚色', '深膚色'][i]} accessibilityState={{ selected: skin === i }} onPress={() => onSkin(i)} testID={`pet-skin-${i}`}
                  style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: petColors.art[(['hand1', 'hand3', 'hand5'] as const)[i]], borderWidth: 2, borderColor: skin === i ? t.accent : t.c.border }} />
              ))}
            </View>
          </>
        ) : tab === 'food' ? (
          PET_FOODS.map(([k, n]) => tile(`food-${k}`, n, <Art xml={petFoodSvg(k, 0, `tray${k}`, petColors)} viewBox="-16 -18 32 34" size={36} />, () => onFeed(k), k === favorite ? 'star' : undefined))
        ) : tab === 'ball' ? (
          PET_BALLS.map(([k, n]) => tile(`ball-${k}`, n, <Art xml={petBallSvg(k, petColors)} viewBox="-14 -14 28 28" size={34} />, () => onBall(k)))
        ) : (
          motions.map(([k, n]) => (
            <Pressable key={k} accessibilityRole="button" onPress={() => onMotion(k)} testID={`pet-motion-${k}`}
              style={({ pressed }) => ({ paddingHorizontal: t.space[3], height: 40, borderRadius: t.radius.pill, justifyContent: 'center', backgroundColor: t.c.surface, borderWidth: 2, borderColor: t.c.border, transform: [{ scale: pressed ? 0.94 : 1 }] })}>
              <Text style={[t.type.control, { color: t.c.ink }]}>{n}</Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}
