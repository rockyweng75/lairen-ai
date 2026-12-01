import { Fragment } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';
import { LairenTab } from '../features/Lairen';

/** 模組底部選單（主色依模組）；＃107「來人」按鈕固定在正中間，所有模組共用 */
export function ModuleTabBar({ tabs, state, navigateToTab }: { tabs: Record<string, { label: string; icon: IconName }>; state: { index: number; routes: Array<{ key: string; name: string }> }; navigateToTab: (key: string) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const mid = Math.ceil(state.routes.length / 2);
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: t.size.nav - 8 + Math.max(8, insets.bottom), paddingBottom: Math.max(8, insets.bottom), backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.border }}>
      {state.routes.map((r, i) => {
        const meta = tabs[r.name] ?? { label: r.name, icon: 'more' as IconName };
        const on = state.index === i;
        return (
          <Fragment key={r.key}>
          {i === mid ? <LairenTab /> : null}
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={meta.label} testID={`tab-${r.name}`} onPress={() => !on && navigateToTab(r.key)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <Icon name={meta.icon} size={22} color={on ? t.accent : t.c.muted} />
            <Text style={[t.type.micro, { color: on ? t.accent : t.c.muted, fontWeight: on ? '700' : '500' }]}>{meta.label}</Text>
          </Pressable>
          </Fragment>
        );
      })}
      {state.routes.length < 2 ? <LairenTab /> : null}
    </View>
  );
}
