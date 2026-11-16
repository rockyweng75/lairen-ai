import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { useNotifications } from './useNotifications';
import { Icon } from '../components/Icon';

/** 鈴鐺：有未讀時顯示紅點與數字 */
export function NotifyBell() {
  const t = useTheme();
  const router = useRouter();
  const unread = useNotifications().filter((n) => !n.read).length;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={unread ? `通知，${unread} 則未讀` : '通知'} onPress={() => router.push('/notifications')} testID="notify-bell" style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="bell" size={22} color={t.c.ink2} />
      {unread ? (
        <View testID="notify-dot" style={{ position: 'absolute', top: 6, right: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: t.c.danger, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[t.type.micro, { color: t.c.onAccent }]}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
