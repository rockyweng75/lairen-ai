import { Pressable, Text, View } from 'react-native';
import { useToast } from './Toast';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

/**
 * 同步狀態：未設定同步／即時同步／同步中／離線／錯誤
 * compact（issue 232）：頁首空間不夠時只顯示圓點，點一下用提示列說明
 */
export function SyncStatus({ compact }: { compact?: boolean } = {}) {
  const t = useTheme();
  const toast = useToast();
  const { syncStatus } = useSession();
  const { label, color } = (() => {
    switch (syncStatus.state) {
      case 'off':
        // 被移除的裝置（#52）：停止同步
        return { label: syncStatus.message ? '已停止同步' : '只存在這台裝置', color: t.c.muted };
      case 'syncing':
        return { label: '同步中', color: t.c.info };
      case 'offline':
        return { label: '離線・連上後自動同步', color: t.c.warning };
      case 'error':
        return { label: '同步失敗', color: t.c.danger };
      default:
        return { label: syncStatus.live ? '即時同步' : '已同步', color: t.accent };
    }
  })();
  if (compact) {
    return (
      <Pressable testID="sync-status" accessibilityRole="button" accessibilityLabel={label} accessibilityHint="顯示同步狀態" onPress={() => toast.show({ message: label })}
        style={{ minWidth: t.size.touch, minHeight: t.size.touch, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      </Pressable>
    );
  }
  return (
    <View testID="sync-status" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1], flexShrink: 1, minWidth: 0 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, flexShrink: 0 }} />
      <Text style={[t.type.caption, { color: t.c.muted, flexShrink: 1 }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}
