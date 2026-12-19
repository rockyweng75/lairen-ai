import { formatQuantity } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, EmptyState, FormField, useToast, type ToastOptions } from '../../../components';
import { ItemIcon } from '../../../components/ItemIcon';
import { itemViews } from '../data';
import { frequentUsed } from '../quick';
import { normalizeItemName } from '../shoppingMatch';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { useTheme } from '../../../theme';
import { useQuickRecord } from './useQuickRecord';

/**
 * 今天頁「用掉」（#62）：常用品項（近 30 天用掉次數最多的 8 個）＋搜尋；
 * 點品項即用掉 1 個基本單位，可連點（3 秒內合併成一筆），Toast 可復原。
 */
export function QuickUseSheet({ visible, onClose, aboveNav }: { visible: boolean; onClose: () => void; aboveNav?: boolean }) {
  const t = useTheme();
  const today = useToday();
  const { sync } = useSession();
  const toast = useToast();
  // BottomSheet 是 Modal，會蓋住 Toast：連點時在面板裡顯示結果；關閉時把最後一則交給 Toast，仍可復原
  const [notice, setNotice] = useState<(ToastOptions & { key: number }) | null>(null);
  const quick = useQuickRecord({ aboveNav, show: (o) => setNotice({ ...o, key: Date.now() }) });
  const [q, setQ] = useState('');
  useEffect(() => { if (visible) { setQ(''); setNotice(null); } }, [visible]);
  const close = () => {
    if (notice) toast.show({ ...notice, aboveNav });
    onClose();
  };
  const term = normalizeItemName(q);
  const list = useMemo(() => {
    if (!visible) return [];
    if (term) return itemViews(sync).filter((i) => i.trackingType === 'Consumable' && i.stock > 0 && normalizeItemName(i.name).includes(term)).slice(0, 12);
    const top = frequentUsed(sync, today);
    // 還沒有用掉紀錄時，先列有庫存的耗材
    return top.length ? top : itemViews(sync).filter((i) => i.trackingType === 'Consumable' && i.stock > 0).slice(0, 8);
  }, [visible, sync, today, term]);

  return (
    <BottomSheet visible={visible} onClose={close} title="用掉" testID="quick-use">
      {notice ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" testID="quick-use-notice" style={{ backgroundColor: t.c.toastBg, borderRadius: t.radius.md, paddingHorizontal: t.space[4], minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <Text style={[t.type.control, { color: t.c.toastFg, flex: 1 }]}>{notice.message}</Text>
          {notice.action ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { const a = notice.action!; setNotice(null); a.onPress(); }} testID="quick-use-add-shopping" style={{ minHeight: t.size.touch, justifyContent: 'center' }}>
              <Text style={[t.type.control, { color: t.c.toastAction, fontWeight: '700' }]}>{notice.action.label}</Text>
            </Pressable>
          ) : null}
          {notice.onUndo ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={async () => { const u = notice.onUndo!; setNotice({ message: '已復原', key: Date.now() }); await u(); }} testID="quick-use-undo" style={{ minHeight: t.size.touch, justifyContent: 'center' }}>
              <Text style={[t.type.control, { color: t.c.toastAction, fontWeight: '700' }]}>復原</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <FormField label="" value={q} onChangeText={setQ} placeholder="搜尋物品" testID="quick-use-search" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>{term ? '搜尋結果' : '常用品項'}・點一下用掉 1 個，可連點</Text>
      {!list.length ? <EmptyState icon="search" text={term ? '沒有符合、還有庫存的耗材。' : '還沒有有庫存的耗材。'} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {list.map((i) => (
          <Pressable key={i.id} accessibilityRole="button" accessibilityLabel={`用掉 1 ${i.baseUnit}${i.name}，剩 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}`} onPress={() => quick.step(i, 'use')} testID={`quick-use-${i.name}`}
            style={{ width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[3], minHeight: t.size.row, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surface }}>
            <ItemIcon item={i} size={32} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{i.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>剩 {formatQuantity(i.stock, i.baseUnit, i.conversions)}</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </BottomSheet>
  );
}
