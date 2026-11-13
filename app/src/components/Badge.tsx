import { Text, View } from 'react-native';
import { useTheme } from '../theme';

export type BadgeTone = 'neutral' | 'ok' | 'warning' | 'info' | 'pending' | 'danger' | 'tag';

/** 不可點的狀態標籤：文字＋顏色 */
export function Badge({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  const t = useTheme();
  const map = {
    neutral: [t.c.surfaceSubtle, t.c.ink2],
    ok: [t.c.inventoryTint, t.c.inventory],
    warning: [t.c.warningTint, t.c.warning],
    info: [t.c.infoTint, t.c.info],
    pending: [t.c.ledgerTint, t.c.ledgerStrong],
    danger: [t.c.dangerTint, t.c.danger],
    tag: [t.c.surface, t.c.muted],
  }[tone];
  return (
    <View style={{ backgroundColor: map[0], borderRadius: t.radius.pill, paddingHorizontal: 8, paddingVertical: 2, borderWidth: tone === 'tag' ? 1 : 0, borderColor: t.c.fieldBorder, alignSelf: 'flex-start' }}>
      <Text style={[t.type.micro, { color: map[1] }]}>{tone === 'tag' ? `#${label}` : label}</Text>
    </View>
  );
}
