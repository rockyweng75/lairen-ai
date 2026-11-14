import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Button, Screen } from '../../components';
import { useTheme } from '../../theme';

/** 加入家庭：掃描家人手機上的 QR Code（含家庭 id、金鑰與同步方式），於下一階段開放 */
export default function JoinHousehold() {
  const t = useTheme();
  const router = useRouter();
  return (
    <Screen title="加入家人的家" subtitle="請家人在「家庭」頁出示 QR Code，用這支手機掃描。" footer={<Button label="返回" variant="secondary" block onPress={() => router.back()} />}>
      <View style={{ backgroundColor: t.c.infoTint, borderRadius: t.radius.lg, padding: t.space[4] }}>
        <Text style={[t.type.control, { color: t.c.info }]}>掃描加入功能將在設定同步方式後開放。目前可先「建立新的家」在這台裝置上使用。</Text>
      </View>
    </Screen>
  );
}
