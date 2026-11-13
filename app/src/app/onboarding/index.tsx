import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Button, Screen } from '../../components';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

export default function Welcome() {
  const t = useTheme();
  const router = useRouter();
  const { user, logout } = useSession();
  return (
    <Screen
      title={`歡迎，${user?.displayName ?? ''}`}
      subtitle="先建立你的家，或用家人給的邀請碼加入。"
      footer={
        <>
          <Button label="建立新的家" block onPress={() => router.push('/onboarding/create')} testID="go-create" />
          <Button label="我有邀請碼" variant="outline" block onPress={() => router.push('/onboarding/join')} testID="go-join" />
          <Button label="登出" variant="secondary" size="md" block onPress={logout} />
        </>
      }
    >
      <View style={{ backgroundColor: t.accentTint, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[2] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.inventoryStrong }]}>一家人共用一份清單</Text>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>家裡有什麼、放在哪、什麼時候該補貨，全家人都看得到，改了馬上同步。</Text>
      </View>
    </Screen>
  );
}
