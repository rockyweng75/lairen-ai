import { Text, View } from 'react-native';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

/** 同步狀態：即時同步／離線・n 筆待送／送出中 */
export function SyncStatus() {
  const t = useTheme();
  const { live, offline, outbox } = useSession();
  const pending = outbox.length;
  const label = offline ? (pending ? `離線・${pending} 筆待送出` : '離線') : pending ? `送出中・${pending} 筆` : live ? '即時同步' : '連線中';
  const color = offline ? t.c.warning : live && !pending ? t.accent : t.c.muted;
  return (
    <View testID="sync-status" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={[t.type.caption, { color: t.c.muted }]}>{label}</Text>
    </View>
  );
}
