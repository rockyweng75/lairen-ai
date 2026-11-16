import { MODULE_REGISTRY } from '@home/shared';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { BackHeader, Badge, Screen } from '../components';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { useTheme } from '../theme';
import { MODULE_ICON } from '../features/icons';
import { IconTile } from '../components/Icon';

const ROUTE: Record<string, string> = { inventory: '/home', ledger: '/ledger', plans: '/plans', vehicle: '/vehicle' };
const ACCENT: Record<string, 'inventory' | 'ledger' | 'plans' | 'vehicle'> = { inventory: 'inventory', ledger: 'ledger', plans: 'plans', vehicle: 'vehicle' };

/** 模組切換：只列出家庭已啟用的模組；開關在「家庭」頁 */
export default function Modules() {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const enabled = new Set(liveRows<{ key: string; isEnabled: boolean }>(sync, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  const list = MODULE_REGISTRY.filter((m) => !m.comingSoon && (m.required || enabled.has(m.key)));
  return (
    <Screen>
      <BackHeader title="切換模組" />
      {list.map((m) => {
        const ready = !!ROUTE[m.key];
        const accent = t.c[ACCENT[m.key] ?? 'inventory'];
        return (
          <Pressable
            key={m.key}
            accessibilityRole="button"
            disabled={!ready}
            onPress={() => router.replace(ROUTE[m.key] as never)}
            testID={`module-open-${m.key}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[4], borderRadius: t.radius.xl, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border, opacity: ready ? 1 : 0.6 }}
          >
            <IconTile name={MODULE_ICON[m.key]} tint={t.c[`${ACCENT[m.key] ?? 'inventory'}Tint` as keyof typeof t.c] as string} color={accent} size={40} />
            <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{m.name}</Text>
            {ready ? <Text style={[t.type.control, { color: accent }]}>開啟</Text> : <Badge label="即將推出" />}
          </Pressable>
        );
      })}
      <Text style={[t.type.caption, { color: t.c.muted }]}>要開啟或關閉模組，請到「家庭」頁。</Text>
    </Screen>
  );
}
