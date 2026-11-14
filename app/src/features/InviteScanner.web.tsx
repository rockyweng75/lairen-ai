import { Text, View } from 'react-native';
import { Button } from '../components';
import { useTheme } from '../theme';

/** 網頁版不掃描，改貼上文字邀請碼 */
export function InviteScanner({ onCancel }: { onScanned: (value: string) => void; onCancel: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, padding: t.space[4], gap: t.space[4], justifyContent: 'center', backgroundColor: t.c.bg }}>
      <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>網頁版請貼上文字邀請碼。</Text>
      <Button label="返回" variant="secondary" block onPress={onCancel} />
    </View>
  );
}
