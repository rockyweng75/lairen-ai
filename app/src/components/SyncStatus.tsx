import { Text, View } from 'react-native';
import { useTheme } from '../theme';

/** 同步狀態：尚未設定同步管道時，資料只存在這台裝置 */
export function SyncStatus() {
  const t = useTheme();
  const label = '只存在這台裝置';
  return (
    <View testID="sync-status" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.c.muted }} />
      <Text style={[t.type.caption, { color: t.c.muted }]}>{label}</Text>
    </View>
  );
}
