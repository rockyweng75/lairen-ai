import { REPEAT_LABEL, SHOPPING_SCOPE_LABEL, todayTaipei, type SourceRef } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, EmptyState, Notice } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { Icon } from '../../../components/Icon';
import { ItemIcon } from '../../../components/ItemIcon';
import { isModuleOn } from '../../../data/modules';
import { tripShoppingList, type PlanRow } from '../../plans/data';
import { useSession } from '../../../data/session';
import { liveRows } from '../../../data/sync';
import { useTheme } from '../../../theme';

/** 預約採購待辦的內容：即時顯示清單；「買好了：完成採購」開完成採購，完成後待辦自動打勾 */
export function TripDetailSheet({ trip, onClose, onComplete }: { trip: { event: PlanRow; due: string } | null; onClose: () => void; onComplete: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const today = todayTaipei();
  const inventoryOn = isModuleOn(sync, 'inventory');
  const list = useMemo(() => (trip ? tripShoppingList(sync, trip.event, today) : []), [sync, trip, today]);
  const members = new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName]));
  const e = trip?.event;
  return (
    <BottomSheet
      visible={!!trip}
      onClose={onClose}
      title={e ? `${e.title}・${list.length} 項` : ''}
      testID="trip-detail"
      footer={
        <View style={{ gap: t.space[2] }}>
          {inventoryOn ? <Button label="買好了：完成採購" block onPress={() => { onClose(); router.push(`/shopping?action=checkout&trip=${e!.id}` as never); }} testID="trip-checkout" /> : null}
          <Button label="標示完成" variant={inventoryOn ? 'secondary' : 'primary'} size="md" block onPress={() => { onClose(); onComplete(); }} testID="trip-done" />
        </View>
      }
    >
      {e && trip ? (
        <>
          <Text style={[t.type.caption, { color: t.c.muted }]}>
            {formatDate(trip.due)}{e.startTime ? ` ${e.startTime}` : ''}・{e.assignees.length ? e.assignees.map((a) => members.get(a) ?? '家人').join('、') : '不指定'}・{SHOPPING_SCOPE_LABEL[e.shoppingScope ?? 'all']}{e.repeat !== 'None' ? `・${REPEAT_LABEL[e.repeat]}` : ''}
          </Text>
          {e.source ? <SourceLink source={e.source} /> : null}
          {!inventoryOn ? <Notice tone="info" text="居家倉管已停用，看不到採購清單。" /> : !list.length ? <EmptyState icon="shopping" text={e.shoppingScope === 'low' ? '目前沒有快用完的東西。' : '採購清單是空的。'} /> : null}
          {inventoryOn ? list.map((r) => (
            <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }} testID={`trip-item-${r.name}`}>
              <ItemIcon item={r.item ?? { name: r.name, trackingType: 'Consumable' }} size={28} />
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{r.name}</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.ink2 }]}>{r.quantity} {r.unit}</Text>
            </View>
          )) : null}
        </>
      ) : null}
    </BottomSheet>
  );
}

const SOURCE_HREF: Partial<Record<SourceRef['kind'], (id: string | null) => string | null>> = {
  shopping: () => '/shopping',
  schedule: (id) => (id ? `/asset/${id.split(':')[0]}` : null),
  warranty: (id) => (id ? `/asset/${id}` : null),
  vehicle: () => '/vehicle',
  planEvent: () => '/plans',
  poll: (id) => (id ? `/polls/${id}` : null),
  anniversary: (id) => (id ? `/anniversaries?open=${id}` : '/anniversaries'),
};

/** 來源連結：來源模組啟用時可點回去，停用時只顯示文字 */
export function SourceLink({ source }: { source: SourceRef }) {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const href = isModuleOn(sync, source.module) ? SOURCE_HREF[source.kind]?.(source.id) ?? null : null;
  const text = <Text style={[t.type.caption, { color: href ? t.accent : t.c.muted }]}>來自：{source.label}</Text>;
  if (!href) return <View testID="source-text">{text}</View>;
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(href as never)} hitSlop={8} testID="source-link" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
      {text}
      <Icon name="forward" size={14} color={t.accent} />
    </Pressable>
  );
}
