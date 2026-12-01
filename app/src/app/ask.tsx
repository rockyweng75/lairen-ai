import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { LAST_MODULE_KEY, startRoute } from '../data/modules';
import { persist } from '../data/persist';
import { useSession } from '../data/session';
import { useLairen } from '../features/Lairen';
import { useTheme } from '../theme';

/**
 * ＃107：從桌面小工具、捷徑開「來人」面板的路由（/ask?action=photo|type|voice）。
 * 開面板後回到上一頁；沒有上一頁就回到起始模組（面板蓋在上面）。
 */
export default function Ask() {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const { open } = useLairen();
  const { action } = useLocalSearchParams<{ action?: string }>();
  useEffect(() => {
    void persist.read<string>(LAST_MODULE_KEY).catch(() => null).then((last) => {
      if (router.canGoBack()) router.back();
      else router.replace(startRoute(sync, last) as never);
      open(action === 'photo' ? { photo: 'camera' } : action === 'voice' ? { voice: true } : {});
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg }}><ActivityIndicator color={t.accent} /></View>;
}
