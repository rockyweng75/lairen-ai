import { LINK_EXAMPLES, LINK_LIMITS } from '@home/shared';
import * as Clipboard from 'expo-clipboard';
import { Text, View } from 'react-native';
import { BackHeader, Button, Card, Screen, useToast } from '../components';
import { useTheme } from '../theme';

/** ＃110 設定 → 進階 → 連結指令：列出所有 lairen:// 指令與範例，可複製給捷徑、Tasker 使用 */
export default function LinkCommands() {
  const t = useTheme();
  const toast = useToast();
  const copy = async (url: string) => {
    await Clipboard.setStringAsync(url);
    toast.show({ message: '已複製連結' });
  };
  return (
    <Screen>
      <BackHeader title="連結指令" />
      <View style={{ gap: t.space[3] }}>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>其他 App、捷徑或 Tasker 可以用這些連結呼叫來人。連結只會把內容帶進來人面板，要寫入的資料一律顯示確認卡，標示「來自其他 App 的指令」，你確認後才寫入。</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="link-rules">文字最多 {LINK_LIMITS.text} 字；不接受金鑰、同步設定或帳號類參數；不認得的指令或參數會被拒絕；上鎖的模組要先解鎖；個人帳不能從外部開啟。回報日誌只記指令類型，不記內容。</Text>
        {LINK_EXAMPLES.map((e) => (
          <Card key={e.url} testID={`link-${e.title}`}>
            <View style={{ gap: t.space[1] }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{e.title}</Text>
              <Text selectable style={[t.type.control, { color: t.c.ink2 }]}>{e.url}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{e.note}</Text>
              <Button label="複製" icon="open" variant="outline" size="sm" onPress={() => void copy(e.url)} style={{ alignSelf: 'flex-start' }} testID={`link-copy-${e.title}`} />
            </View>
          </Card>
        ))}
        <Text style={[t.type.caption, { color: t.c.muted }]}>Android 測試：adb shell am start -d "lairen://ask?text=衛生紙還剩幾包"</Text>
      </View>
    </Screen>
  );
}
