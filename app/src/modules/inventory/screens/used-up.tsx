import { formatQuantity } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, EmptyState, FormField, useToast } from '../../../components';
import { ItemIcon } from '../../../components/ItemIcon';
import { itemViews, type ItemView } from '../data';
import { useSession } from '../../../data/session';
import { UsedUpSheet } from '../components/UsedUpSheet';
import { useTheme } from '../../../theme';

/** 用完了：先選物品，再用「用完補登」面板記錄（桌面小工具「用完了」的入口） */
export default function UsedUp() {
  const t = useTheme();
  const toast = useToast();
  const { sync } = useSession();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<ItemView | null>(null);
  const items = useMemo(
    () => itemViews(sync).filter((i) => i.trackingType === 'Consumable').sort((a, b) => (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0) || a.name.localeCompare(b.name, 'zh-Hant')),
    [sync],
  );
  const term = q.trim();
  const shown = term ? items.filter((i) => i.name.includes(term)) : items;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="哪個用完了？" />
        <FormField label="" value={q} onChangeText={setQ} placeholder="搜尋物品，例：衛生紙" testID="usedup-search" />
        {!items.length ? <EmptyState icon="box" text="還沒有耗材。新增物品或完成採購後，用完時可以在這裡補登。" testID="usedup-pick-empty" /> : null}
        {items.length && !shown.length ? <Text style={[t.type.body, { color: t.c.muted }]}>找不到「{term}」</Text> : null}
        <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, overflow: 'hidden' }}>
          {shown.map((i, n) => (
            <Pressable key={i.id} accessibilityRole="button" onPress={() => setPicked(i)} testID={`usedup-pick-${i.name}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], minHeight: t.size.row, borderTopWidth: n ? 1 : 0, borderTopColor: t.c.divider }}>
              <ItemIcon item={i} size={32} />
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]} numberOfLines={1}>{i.name}</Text>
              <Text style={[t.type.caption, { color: i.low ? t.c.warning : t.c.muted }]}>剩 {formatQuantity(i.stock, i.baseUnit, i.conversions)}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
      <UsedUpSheet item={picked} onClose={() => setPicked(null)} onDone={(message, undo) => toast.show({ message, onUndo: async () => undo() })} />
    </SafeAreaView>
  );
}
