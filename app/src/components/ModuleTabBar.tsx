import { Fragment } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';
import { LairenTab } from '../features/Lairen';

/**
 * 底部分頁（#63 全 App 統一）：只畫 slots 指定的分頁（依 slots 順序），＃107「來人」按鈕固定在正中間。
 * 不在 slots 的畫面（例：車輛不在底部時）仍可進入，此時沒有分頁亮起。
 */
export function ModuleTabBar({ tabs, slots, state, navigateToTab }: { tabs: Record<string, { label: string; icon: IconName }>; slots?: readonly string[]; state: { index: number; routes: Array<{ key: string; name: string }> }; navigateToTab: (key: string) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const routes = slots ? slots.map((s) => state.routes.find((r) => r.name === s)).filter((r): r is { key: string; name: string } => !!r) : state.routes;
  const current = state.routes[state.index]?.name;
  const mid = Math.ceil(routes.length / 2);
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: t.size.nav - 8 + Math.max(8, insets.bottom), paddingBottom: Math.max(8, insets.bottom), backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.border }}>
      {routes.map((r, i) => {
        const meta = tabs[r.name] ?? { label: r.name, icon: 'more' as IconName };
        const on = current === r.name;
        return (
          <Fragment key={r.key}>
          {i === mid ? <LairenTab /> : null}
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={meta.label} testID={`tab-${r.name}`} onPress={() => !on && navigateToTab(r.key)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <Icon name={meta.icon} size={22} color={on ? t.accent : t.c.muted} />
            <Text style={[t.type.micro, { color: on ? t.accent : t.c.muted, fontWeight: on ? '700' : '500' }]} numberOfLines={1}>{meta.label}</Text>
          </Pressable>
          </Fragment>
        );
      })}
      {routes.length < 2 ? <LairenTab /> : null}
    </View>
  );
}
