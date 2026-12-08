import { Children, Fragment, isValidElement, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/**
 * 設定清單：分組標題＋圓角卡片，列與列之間用分隔線（取代一整排外框按鈕）。
 * 一列＝圖示、標題、說明（選填）、右側（數值、開關或箭頭）。
 */
export function SettingsGroup({ title, footer, children, testID }: { title?: string; footer?: string; children: ReactNode; testID?: string }) {
  const t = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View testID={testID} style={{ gap: t.space[2] }}>
      {title ? <Text accessibilityRole="header" style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text> : null}
      <View style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.xl, overflow: 'hidden' }}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: t.c.border, marginLeft: 56 }} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? <Text style={[t.type.caption, { color: t.c.muted, paddingHorizontal: t.space[1] }]}>{footer}</Text> : null}
    </View>
  );
}

export function SettingsRow({ icon, label, detail, value, right, onPress, tone = 'default', disabled, testID }: {
  icon: IconName; label: string; detail?: string; value?: string; right?: ReactNode;
  onPress?: () => void; tone?: 'default' | 'danger'; disabled?: boolean; testID?: string;
}) {
  const t = useTheme();
  const fg = tone === 'danger' ? t.c.danger : t.c.ink;
  const body = (
    <>
      <View style={{ width: 32, height: 32, borderRadius: t.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: tone === 'danger' ? t.c.surfaceSubtle : t.accentTint }}>
        <Icon name={icon} size={18} color={tone === 'danger' ? t.c.danger : t.accent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.body, { color: fg }]}>{label}</Text>
        {detail ? <Text style={[t.type.caption, { color: t.c.muted }]}>{detail}</Text> : null}
      </View>
      {value ? <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{value}</Text> : null}
      {right ?? (onPress ? <Icon name="forward" size={18} color={t.c.muted} /> : null)}
    </>
  );
  const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: t.space[3], minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 12, opacity: disabled ? 0.45 : 1 };
  if (!onPress) return <View testID={testID} style={style}>{body}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={detail} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [style, pressed ? { backgroundColor: t.c.surfaceSubtle } : null]}>
      {body}
    </Pressable>
  );
}
