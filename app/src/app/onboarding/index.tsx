import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Button, Screen } from '../../components';
import { useTheme } from '../../theme';

export default function Welcome() {
  const t = useTheme();
  const router = useRouter();
  return (
    <Screen
      title="居家倉管"
      subtitle="建立你的家，或掃描家人手機上的 QR Code 加入。"
      footer={
        <>
          <Button label="建立新的家" block onPress={() => router.push('/onboarding/create')} testID="go-create" />
          <Button label="加入家人的家" variant="outline" block onPress={() => router.push('/onboarding/join')} testID="go-join" />
        </>
      }
    >
      <View style={{ backgroundColor: t.accentTint, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[2] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.inventoryStrong }]}>資料只存在你家的裝置</Text>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>不需要註冊帳號。家人之間可以用自己的雲端硬碟、家裡的電腦，或同一個 Wi-Fi 同步。</Text>
      </View>
    </Screen>
  );
}
