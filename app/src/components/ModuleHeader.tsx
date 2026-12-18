import { availableModules, type ModuleKey } from '@home/shared';
import { useIsFocused, usePathname, useRouter } from 'expo-router';
import { ReactNode, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLifeSections } from '../data/lifeSections';
import { enabledModuleKeys, MODULE_ROUTE, moduleSummaries, sectionsFor } from '../data/modules';
import { SegmentedControl } from './SegmentedControl';
import { maskSummaries } from '../data/moduleLock';
import { useModuleLocks } from '../features/AppLock';
import { useSession } from '../data/session';
import { MODULE_ICON } from '../features/icons';
import { useTheme } from '../theme';
import { BottomSheet } from './BottomSheet';
import { Chip } from './Chip';
import { Icon, IconTile, type IconName } from './Icon';
import { SyncStatus } from './SyncStatus';

type Accent = 'inventory' | 'ledger' | 'plans' | 'vehicle' | 'life';
const ACCENT: Partial<Record<ModuleKey, Accent>> = { inventory: 'inventory', ledger: 'ledger', plans: 'plans', vehicle: 'vehicle', life: 'life' };

/**
 * 模組頁首（所有模組共用，#37）：模組名稱 ▾，右側小字顯示家庭名稱；
 * 點名稱打開模組選單（BottomSheet）；模組子頁時下方顯示分段切換（#63）。
 * 有副標（今天頁日期）時（issue 232）：不顯示家庭名稱（模組選單標題可看到），同步狀態只留圓點。
 */
export function ModuleHeader({ title, testID, right, subtitle }: { title: string; testID?: string; right?: ReactNode; subtitle?: string }) {
  const t = useTheme();
  const { household } = useSession();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  // #63：模組的子頁（報表、預算…）改為頁首分段切換；底部分頁全 App 統一
  // 背景分頁（例：切到家計簿時仍掛著的今天頁）不跟著目前網址顯示分段
  const pathname = usePathname();
  const focused = useIsFocused();
  const lifeOptions = useLifeSections();
  const sections = focused ? sectionsFor(pathname, lifeOptions) : null;
  const go = (key: string) => { const o = sections?.options.find((x) => x.key === key); if (o && key !== sections!.value) router.replace(o.href as never); };
  return (
    <View style={{ gap: t.space[2] }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}，切換模組`} onPress={() => setOpen(true)} testID={testID} style={{ flexGrow: 1, flexShrink: 0, minHeight: t.size.touch, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[t.type.title, { color: t.c.ink }]} numberOfLines={1}>{title}</Text>
          <Icon name="chevronDown" size={20} color={t.accent} />
          {subtitle ? <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1} testID="header-subtitle">{subtitle}</Text> : null}
        </View>
      </Pressable>
      {/* issue 214：標題與日期不縮；issue 232 有副標時不擠家庭名稱，避免只剩「甜…」 */}
      {household && !subtitle ? <Text style={[t.type.caption, { color: t.c.muted, maxWidth: 120, flexShrink: 1 }]} numberOfLines={1} testID="header-household">{household.name}</Text> : null}
      <SyncStatus compact={!!subtitle} />
      {right}
      <ModuleSwitcher visible={open} onClose={() => setOpen(false)} />
    </View>
    {sections && sections.module === 'life' ? (
      // #64 生活資訊分類列：今天＋開啟的分類＋設定＋自訂（可橫向捲動）
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2], paddingVertical: 2 }} testID="tab">
        {sections.options.map((o) => <Chip key={o.key} role="radio" label={o.label} selected={o.key === sections.value} onPress={() => go(o.key)} testID={`tab-${o.key}`} />)}
        <Chip label="自訂" icon="customize" onPress={() => router.replace(`/life?customize=${Date.now()}` as never)} testID="tab-customize" />
      </ScrollView>
    ) : sections ? (
      <SegmentedControl value={sections.value} options={sections.options.map((o) => ({ value: o.key, label: o.label }))} testID="tab" onChange={go} />
    ) : null}
    </View>
  );
}

/** 模組選單：家庭名稱、已啟用模組（附今日摘要）、全家共用入口 */
export function ModuleSwitcher({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const { household, sync } = useSession();
  const on = useMemo(() => new Set(enabledModuleKeys(sync)), [sync]);
  // #94：上鎖且還沒解鎖的模組只顯示「已上鎖」
  const { hidden } = useModuleLocks();
  const summaries = useMemo(() => (visible ? maskSummaries(moduleSummaries(sync), hidden) : {}), [sync, visible, hidden]);
  const go = (href: string, replace = false) => {
    onClose();
    if (replace) {
      if (router.canDismiss()) router.dismissAll();
      router.replace(href as never);
    } else router.push(href as never);
  };
  const list = availableModules().filter((m) => on.has(m.key));
  const shared: Array<{ key: string; label: string; icon: IconName; href: string }> = [
    { key: 'household', label: '家庭與設定', icon: 'family', href: '/household' },
    { key: 'notifications', label: '通知', icon: 'bell', href: '/notifications' },
  ];
  return (
    <BottomSheet visible={visible} onClose={onClose} title={household?.name ?? '切換模組'} testID="module-sheet">
      <Text style={[t.type.label, { color: t.c.ink2 }]}>模組</Text>
      {list.map((m) => {
        const accent = ACCENT[m.key] ?? 'inventory';
        const route = MODULE_ROUTE[m.key];
        return (
          <Pressable
            key={m.key}
            accessibilityRole="button"
            disabled={!route}
            onPress={() => route && go(route, true)}
            testID={`module-open-${m.key}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.xl, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}
          >
            <IconTile name={MODULE_ICON[m.key]} tint={t.c[`${accent}Tint`]} color={t.c[accent]} size={40} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{m.name}</Text>
              {summaries[m.key] ? <Text style={[t.type.caption, { color: t.c.muted }]} testID={`module-summary-${m.key}`}>{summaries[m.key]}</Text> : null}
            </View>
            <Icon name="forward" size={20} color={t.c.muted} />
          </Pressable>
        );
      })}
      <Text style={[t.type.label, { color: t.c.ink2 }]}>全家共用</Text>
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        {shared.map((x) => (
          <Pressable key={x.key} accessibilityRole="button" onPress={() => go(x.href)} testID={`${x.key}-open`} style={{ flex: 1, alignItems: 'center', gap: t.space[1], paddingVertical: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}>
            <Icon name={x.icon} size={22} color={t.accent} />
            <Text style={[t.type.control, { color: t.c.ink }]}>{x.label}</Text>
          </Pressable>
        ))}
      </View>
    </BottomSheet>
  );
}
