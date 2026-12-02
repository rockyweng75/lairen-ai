import { linkLogLabel, parseLairenLink } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { diag } from '../data/diagLog';
import { startRoute } from '../data/modules';
import { useSession } from '../data/session';
import { useLairen } from '../features/Lairen';
import { useTheme } from '../theme';

/**
 * ＃107：從桌面小工具、捷徑開「來人」面板的路由（/ask?action=photo|type|voice）。
 * ＃110：連結指令（lairen://…，+native-intent 轉成 /ask?link=…）在這裡解析與驗證，交給面板顯示確認卡；
 * 回報日誌只記指令類型，不記內容。開面板後回到上一頁；沒有上一頁就回到今天（面板蓋在上面）。
 */
export default function Ask() {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const { open } = useLairen();
  const { action, link } = useLocalSearchParams<{ action?: string; link?: string }>();
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (router.canGoBack()) router.back();
      else router.replace(startRoute(sync) as never);
      if (link != null) {
        const r = parseLairenLink(String(link));
        diag('app', r.ok ? 'info' : 'warn', linkLogLabel(r));
        open({ external: r });
        return;
      }
      open(action === 'photo' ? { photo: 'camera' } : action === 'voice' ? { voice: true } : {});
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg }}><ActivityIndicator color={t.accent} /></View>;
}
