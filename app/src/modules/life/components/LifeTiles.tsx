import type { Level } from '@home/shared';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Icon';
import { useTheme } from '../../../theme';
import { toneColors } from '../../../features/icons';

/**
 * issue 102 生活資訊的「圖示＋數值」元件。螢幕閱讀器只唸 a11y 標籤（完整文字），數值與小字不重複唸；
 * 等級除了顏色一定附文字（低、中、高…），不只靠顏色。
 */

/** 等級小標籤：淡底＋狀態色文字 */
export function LevelPill({ level, testID }: { level: Level; testID?: string }) {
  const t = useTheme();
  const c = toneColors(t, level.tone);
  return (
    <View testID={testID} aria-hidden importantForAccessibility="no-hide-descendants" style={{ backgroundColor: c.bg, borderRadius: t.radius.pill, paddingHorizontal: t.space[2], paddingVertical: 1 }}>
      <Text style={[t.type.micro, { color: c.fg }]} numberOfLines={1}>{level.label}</Text>
    </View>
  );
}

/** 天氣剪報（主紙）下方一排：圖示＋數值＋小字標籤（＋等級） */
export function HeroStat({ icon, value, label, level, a11y, testID }: { icon: IconName; value: string; label: string; level?: Level | null; a11y: string; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} accessible accessibilityLabel={a11y} style={{ flex: 1, alignItems: 'center', gap: 2, minWidth: 64 }}>
      <Icon name={icon} size={20} color={t.c.paperInk} label={a11y} />
      <Text aria-hidden style={[t.type.bodyStrong, { color: t.c.paperInk }]} numberOfLines={1}>{value}</Text>
      <Text aria-hidden style={[t.type.micro, { color: t.c.paperInk, opacity: 0.85 }]} numberOfLines={1}>{label}</Text>
      {level ? <LevelPill level={level} /> : null}
    </View>
  );
}

/** 彩色淡底圖示方塊 */
export function IconBox({ icon, fg, bg, label, size = 40, testID }: { icon: IconName; fg: string; bg: string; label?: string; size?: number; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ width: size, height: size, borderRadius: t.radius.lg, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={Math.round(size / 2)} color={fg} label={label} />
    </View>
  );
}

/** 卡片標頭：圖示方塊＋粗體數值＋小字來源（右邊可放動作） */
export function TileHeader({ icon, fg, bg, value, source, right, iconLabel, testID }: { icon: IconName; fg: string; bg: string; value: string; source?: string | null; right?: ReactNode; iconLabel?: string; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      <IconBox icon={icon} fg={fg} bg={bg} label={iconLabel} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={2}>{value}</Text>
        {source ? <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{source}</Text> : null}
      </View>
      {right}
    </View>
  );
}
