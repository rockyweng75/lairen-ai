import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { SyncStatus } from './SyncStatus';

/** 模組頁首：名稱＋下拉圖示，點了切換模組 */
export function ModuleHeader({ title, testID }: { title: string; testID?: string }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="切換模組" onPress={() => router.push('/modules')} testID={testID} style={{ flex: 1, minHeight: t.size.touch, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[t.type.title, { color: t.c.ink }]}>{title}</Text>
          <Icon name="chevronDown" size={20} color={t.accent} />
        </View>
      </Pressable>
      <SyncStatus />
    </View>
  );
}
