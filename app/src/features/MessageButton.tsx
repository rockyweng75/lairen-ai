import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../components/Icon';
import { unreadTotal } from '../data/messages';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { useModuleLocks } from './AppLock';

/** issue 104-A 首頁頁首的家庭訊息入口（未讀數） */
export function MessageButton() {
  const t = useTheme();
  const router = useRouter();
  const { sync, me } = useSession();
  const { hidden } = useModuleLocks();
  const unread = useMemo(() => (me ? unreadTotal(sync, me.id) : 0), [sync, me]);
  if (!me) return null;
  // 家庭訊息上鎖且還沒解鎖：不顯示未讀數（只留圓點）
  const locked = hidden.has('messages');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={locked ? `家庭訊息（已上鎖${unread ? '，有新訊息' : ''}）` : unread ? `家庭訊息，${unread} 則未讀` : '家庭訊息'} onPress={() => router.push('/messages')} testID="msg-open" style={{ width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="chat" size={22} color={t.c.ink2} />
      {unread && locked ? (
        <View testID="msg-dot" style={{ position: 'absolute', top: 10, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: t.c.danger }} />
      ) : unread ? (
        <View testID="msg-dot" style={{ position: 'absolute', top: 6, right: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: t.c.danger, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[t.type.micro, { color: t.c.onAccent }]}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
