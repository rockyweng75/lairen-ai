import { daysBetween, filterByPeriod, formatNtd, groupByMonth, periodRange, toBase, todayTaipei, type Period } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, BottomSheet, Button, Chip, DayHeader, MonthHeader, PeriodFilter, SegmentedControl, EmptyState, FormField, Stepper, SwipeGroup, SwipeHint, SwipeRow, SyncStatus, useToast } from '../../components';
import { CarrierSheet } from '../../features/CarrierSheet';
import { ShoppingTripSheet } from '../../features/ShoppingTripSheet';
import { formatDate } from '../../components/DateField';
import { isModuleOn } from '../../data/modules';
import { dueTrips, tripShoppingList, tripViews } from '../../data/plans';
import { PurchaseMetaEditor, usePurchaseMeta } from '../../features/PurchaseMeta';
import { itemViews } from '../../data/inventory';
import { boughtViews, UNPLANNED_LABEL } from '../../data/history';
import { shoppingViews, type ShoppingView } from '../../data/ledger';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { liveRows } from '../../data/sync';
import { normalizeItemName, resolveShoppingInput } from '../../data/shoppingMatch';
import { useTheme } from '../../theme';
import { Icon } from '../../components/Icon';
import { ItemIcon } from '../../components/ItemIcon';
import { useToday } from '../../data/today';
import { shoppingSuggestions } from '../../data/quick';

/** 採購清單：勾選放進購物車 → 完成採購（只需確認數量，總額可留空）→ 一次入庫、劃清單、記帳，可整筆復原 */
export default function Shopping() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate, me, sealPersonal } = useSession();
  const today = useToday();
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const rows = useMemo(() => shoppingViews(sync, (id) => (id ? members.get(id) ?? '家人' : '家人')), [sync, members]);
  const items = useMemo(() => itemViews(sync), [sync]);
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState<ShoppingView | null>(null);
  const [editQty, setEditQty] = useState(1);
  const [editUnit, setEditUnit] = useState('');
  const [sheet, setSheet] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [total, setTotal] = useState('');
  const [carrier, setCarrier] = useState(false);
  const [view, setView] = useState<'pending' | 'bought'>('pending');
  const [boughtPeriod, setBoughtPeriod] = useState<Period>({ kind: 'all' });
  // 預設近 90 天；期間早於 90 天時往前多抓
  const boughtDays = useMemo(() => { const from = periodRange(boughtPeriod, today).from; return from ? Math.max(90, daysBetween(from, today) + 1) : 90; }, [boughtPeriod, today]);
  const boughtAll = useMemo(() => boughtViews(sync, (id) => (id ? members.get(id) ?? null : null), boughtDays, today), [sync, members, boughtDays, today]);
  const bought = filterByPeriod(boughtAll, boughtPeriod, today, (b) => b.date);
  const { meta, setMeta, remember } = usePurchaseMeta();
  const cart = rows.filter((r) => r.checked);
  // 預約採購（#37）：家庭計劃啟用時才能預約；完成採購時到期的預約一起打勾
  const plansOn = isModuleOn(sync, 'plans');
  const trips = useMemo(() => (plansOn ? tripViews(sync) : []), [sync, plansOn]);
  const [tripOpen, setTripOpen] = useState(false);
  const [tripId, setTripId] = useState<string | null>(null);
  // 完成採購面板的品項：購物車，或從預約採購「買好了」帶進來的清單
  const [checkout, setCheckout] = useState<ShoppingView[]>([]);
  const term = draft.trim();
  // 建議（#62，只在本機計算）：快用完（低於安全存量）＋常買（近 60 天 ≥ 2 次），點了就加入
  const quickPicks = useMemo(() => shoppingSuggestions(sync, today), [sync, today]);
  const suggestions = term ? items.filter((i) => normalizeItemName(i.name).includes(normalizeItemName(term)) && !rows.some((r) => r.itemId === i.id)).slice(0, 4) : [];

  const add = (itemId: string | null, name: string, unit = '個') => {
    if (rows.some((r) => (itemId ? r.itemId === itemId : r.name === name))) {
      toast.show({ aboveNav: true, message: `「${name}」已在清單上` });
      return setDraft('');
    }
    const m = mutations.addShopping({ itemId, name, quantity: 1, unit });
    mutate(m);
    toast.show({ aboveNav: true, message: `已加入「${name}」`, onUndo: async () => mutate(mutations.deleteShopping(m.ids!.id)) });
    setDraft('');
  };

  /** 輸入框「加入」／送出：與現有物品同名（忽略前後空白、全半形）時自動連到該物品 */
  const addTyped = () => {
    const r = resolveShoppingInput(items, rows, draft);
    if (!r) return;
    if (r.kind === 'duplicate') {
      toast.show({ aboveNav: true, message: `「${r.name}」已在清單上` });
      return setDraft('');
    }
    add(r.itemId, r.name, r.unit);
  };

  const openComplete = (list: ShoppingView[] = cart) => {
    setCheckout(list);
    setQty(Object.fromEntries(list.map((r) => [r.id, r.quantity])));
    setTotal('');
    setSheet(true);
  };

  // 桌面小工具帶 ?action= 進來：add 聚焦輸入、checkout 開完成採購、carrier 開載具設定
  const { action, trip } = useLocalSearchParams<{ action?: string; trip?: string }>();
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (!action) return;
    if (action === 'add') {
      setView('pending');
      setFocusTick((n) => n + 1);
    } else if (action === 'checkout') {
      setView('pending');
      const tv = trip ? tripViews(sync).find((x) => x.event.id === trip) : undefined;
      setTripId(tv ? tv.event.id : null);
      const list = tv && !cart.length ? tripShoppingList(sync, tv.event, todayTaipei()) : cart;
      if (list.length) openComplete(list);
      else toast.show({ aboveNav: true, message: tv ? '清單是空的，沒有要買的東西' : '還沒有勾選要買的項目' });
    } else if (action === 'carrier') setCarrier(true);
    router.setParams({ action: undefined, trip: undefined });
  }, [action]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 這次採購要打勾的預約：從「買好了」帶進來的那一次，以及到今天為止該去的預約 */
  const tripCompletions = () => {
    const out = dueTrips(sync, todayTaipei());
    const tv = tripId ? tripViews(sync).find((x) => x.event.id === tripId) : undefined;
    if (tv && !out.some((x) => x.event.id === tv.event.id)) out.push(tv);
    return out.map((x) => ({ eventId: x.event.id, occurrence: x.due }));
  };

  const complete = () => {
    const amount = total ? Number(total) : null;
    if (total && !(amount! > 0)) return;
    const m = mutations.purchase(sync, {
      date: meta.date, store: meta.store.trim(), paymentMethod: meta.paymentMethod, ownerUserId: meta.personal ? me?.id ?? null : null, total: amount, seal: sealPersonal,
      lines: checkout.map((r) => ({ itemId: r.itemId, freeText: r.itemId ? null : r.name, quantity: qty[r.id] ?? r.quantity, unit: r.unit, shoppingListItemId: r.id })),
      source: 'Shopping',
      memberId: me?.id ?? null,
      tripCompletions: tripCompletions(),
    });
    if (typeof m === 'string') return toast.show({ aboveNav: true, message: m });
    mutate(m);
    remember(meta);
    setSheet(false);
    router.push(`/purchase/${m.purchaseId}?done=1`);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 160, gap: t.space[3] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink, flex: 1 }]}>採購清單</Text>
          {plansOn ? <Button label="預約" variant="outline" size="sm" onPress={() => setTripOpen(true)} testID="trip-open" /> : null}
          <Button label="掃描" variant="outline" size="sm" onPress={() => router.push('/scan')} testID="shop-scan" />
          <Button label="載具" variant="outline" size="sm" onPress={() => setCarrier(true)} testID="carrier-open" />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SyncStatus />
          <Pressable accessibilityRole="button" onPress={() => router.push('/purchase')} hitSlop={8} testID="shop-purchases" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="receipt" size={16} color={t.accent} />
            <Text style={[t.type.control, { color: t.accent }]}>採購紀錄</Text>
          </Pressable>
        </View>
        {trips.length ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/plans/todos')} testID="trip-banner" style={{ backgroundColor: t.accentTint, borderRadius: t.radius.lg, padding: t.space[3], flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Icon name="calendar" size={18} color={t.c.inventoryStrong} />
            <Text style={[t.type.bodyStrong, { color: t.c.inventoryStrong, flex: 1 }]} numberOfLines={1}>已預約：{trips[0].event.title}・{formatDate(trips[0].due)}</Text>
            <Text style={[t.type.control, { color: t.accent }]}>家庭計劃</Text>
          </Pressable>
        ) : null}
        <SegmentedControl value={view} onChange={setView} options={[{ value: 'pending', label: `待買・${rows.length}` }, { value: 'bought', label: '已買' }]} testID="shop-view" />
        {view === 'bought' ? (
          <>
            <PeriodFilter value={boughtPeriod} onChange={setBoughtPeriod} testID="bought-period" />
            {!bought.length ? <EmptyState icon="receipt" text={boughtPeriod.kind !== 'all' ? '這段期間沒有買過東西，換個期間試試。' : '近 90 天還沒有買過東西。完成採購、補登購買或掃發票後，會列在這裡。'} testID="bought-empty" /> : <SwipeHint text="向左滑可再買一次" />}
            {groupByMonth(bought, today, (b) => b.date).map((m) => (
              <View key={m.month} style={{ gap: t.space[2] }} testID={`bought-month-${m.month}`}>
                <MonthHeader label={m.label} count={m.count} />
                {m.days.map((g) => (
                  <View key={g.date} style={{ gap: t.space[2] }}>
                    <DayHeader label={g.label} count={g.rows.length} />
                    <SwipeGroup>
                      {g.rows.map((b) => (
                        <SwipeRow key={b.id} id={b.id} testID={`bought-${b.name}`} onPress={() => b.itemId && router.push(`/item/${b.itemId}`)}
                          actions={[{ label: '再買一次', icon: 'repeat', onPress: () => add(b.itemId, b.name, b.unit) }]}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                            <ItemIcon item={items.find((i) => i.id === b.itemId) ?? { name: b.name, trackingType: 'Consumable' }} size={32} />
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{b.name} {b.quantity} {b.unit}</Text>
                              <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{[b.byName, b.store].filter(Boolean).join('・') || '已買'}</Text>
                            </View>
                            <Badge label={b.planned ? '計畫內' : UNPLANNED_LABEL[b.reason ?? 'Other'] ?? '清單外'} tone={b.planned ? 'ok' : b.reason === 'Impulse' ? 'warning' : 'neutral'} />
                          </View>
                        </SwipeRow>
                      ))}
                    </SwipeGroup>
                  </View>
                ))}
              </View>
            ))}
          </>
        ) : (
        <>
        {quickPicks.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} testID="shop-picks">
            {quickPicks.map((p) => (
              <Chip key={p.item.id} icon={p.kind === 'low' ? 'lowStock' : 'repeat'} label={p.label} onPress={() => add(p.item.id, p.item.name, p.item.baseUnit)} testID={`shop-pick-${p.item.name}`} />
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <FormField key={`shop-input-${focusTick}`} autoFocus={focusTick > 0} label="" value={draft} onChangeText={setDraft} placeholder="新增採購項目，例：雞蛋" onSubmitEditing={addTyped} testID="shop-input" />
          </View>
          <Button label="加入" size="md" disabled={!term} onPress={addTyped} testID="shop-add" />
        </View>
        {suggestions.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {suggestions.map((i) => <Chip key={i.id} label={`物品：${i.name}`} onPress={() => add(i.id, i.name, i.baseUnit)} testID={`shop-suggest-${i.name}`} />)}
          </View>
        ) : null}
        {rows.length ? <SwipeHint /> : <EmptyState icon="shopping" text="清單是空的。物品低於安全存量會自動加入，也可以在上面手動新增。" />}
        <SwipeGroup>
          {rows.map((r) => (
            <SwipeRow
              key={r.id}
              id={r.id}
              testID={`shop-${r.name}`}
              onPress={() => { const m = mutations.toggleShopping(sync, r.id); if (typeof m === 'string') toast.show({ aboveNav: true, message: m }); else mutate(m); }}
              actions={[
                { label: '編輯', icon: 'edit', onPress: () => { setEdit(r); setEditQty(r.quantity); setEditUnit(r.unit); } },
                { label: '刪除', icon: 'delete', onPress: () => { mutate(mutations.deleteShopping(r.id)); toast.show({ aboveNav: true, message: `已刪除「${r.name}」`, onUndo: async () => mutate(mutations.restoreShopping(r.id)) }); } },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <View accessibilityRole="checkbox" accessibilityState={{ checked: !!r.checked }} style={{ width: 24, height: 24, borderRadius: t.radius.sm, borderWidth: 2, borderColor: r.checked ? t.accent : t.c.fieldBorder, backgroundColor: r.checked ? t.accent : t.c.surface, alignItems: 'center', justifyContent: 'center' }}>
                  {r.checked ? <Icon name="check" size={16} color={t.c.onAccent} strokeWidth={3} /> : null}
                </View>
                <ItemIcon item={r.item ?? { name: r.name, trackingType: 'Consumable' }} size={32} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{r.name}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{r.note}</Text>
                </View>
                <Text style={[t.type.bodyStrong, { color: t.c.ink2 }]}>{r.quantity} {r.unit}</Text>
              </View>
            </SwipeRow>
          ))}
        </SwipeGroup>
        <Pressable accessibilityRole="button" onPress={() => router.push('/purchase-add')} testID="purchase-add" style={{ minHeight: t.size.touch, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="add" size={16} color={t.accent} /><Text style={[t.type.control, { color: t.accent }]}>補登購買（清單外、已買過的）</Text></View>
        </Pressable>
        </>
        )}
      </ScrollView>

      {cart.length && view === 'pending' ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: t.space[4], backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.border, flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>購物車・{cart.length} 項</Text>
          <Button label="完成採購" onPress={() => { setTripId(null); openComplete(); }} testID="complete-open" />
        </View>
      ) : null}

      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title={`完成採購・${checkout.length} 項`} testID="complete-sheet" footer={<Button label="完成採購" block onPress={complete} testID="complete-submit" />}>
        {checkout.map((r) => (
          <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{r.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>
                {r.item?.trackingType === 'Consumable'
                  ? `入庫 ${r.item.conversions.length && r.unit !== r.item.baseUnit ? `（${toBase(qty[r.id] ?? r.quantity, r.item.baseUnit, r.item.conversions, r.unit)} ${r.item.baseUnit}）` : ''}`
                  : r.item ? '新增一台設備' : '只記帳'}
              </Text>
            </View>
            <Stepper value={qty[r.id] ?? r.quantity} onChange={(v) => setQty((q) => ({ ...q, [r.id]: v }))} min={1} unit={r.unit} testID={`complete-qty-${r.name}`} />
          </View>
        ))}
        <FormField label="發票總金額（選填）" value={total} onChangeText={(v) => setTotal(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="NT$，可之後再補" testID="complete-total" />
        <PurchaseMetaEditor value={meta} onChange={setMeta} />
        <Text style={[t.type.caption, { color: t.c.muted }]}>效期可之後在首頁「效期待補」補上。</Text>
      </BottomSheet>

      <BottomSheet visible={!!edit} onClose={() => setEdit(null)} title={`編輯「${edit?.name ?? ''}」`} footer={<Button label="儲存" block onPress={() => {
        if (!edit) return;
        mutate(mutations.updateShopping(edit.id, { quantity: editQty, unit: editUnit }));
        toast.show({ aboveNav: true, message: `已更新「${edit.name}」${editQty} ${editUnit}` });
        setEdit(null);
      }} />}>
        <Stepper value={editQty} onChange={setEditQty} min={1} unit={editUnit} />
        {edit?.item ? (
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {[edit.item.baseUnit, ...edit.item.conversions.map((c) => c.unitName)].map((u) => <Chip key={u} role="radio" label={u} selected={editUnit === u} onPress={() => setEditUnit(u)} />)}
          </View>
        ) : (
          <FormField label="單位" value={editUnit} onChangeText={setEditUnit} maxLength={6} />
        )}
      </BottomSheet>

      <CarrierSheet visible={carrier} onClose={() => setCarrier(false)} />
      <ShoppingTripSheet visible={tripOpen} onClose={() => setTripOpen(false)} onDone={(message, undo) => toast.show({ aboveNav: true, message, onUndo: async () => undo() })} />
    </SafeAreaView>
  );
}
