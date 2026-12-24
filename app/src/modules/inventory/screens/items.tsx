import { formatQuantity, locationPath, ASSET_STATUS_LABEL } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, ConfirmDialog, EmptyState, Fab, fabClearance, FormField, HeaderAction, Paper, PaperText, QuickStepper, SegmentedControl, SwipeGroup, SwipeRow, SyncStatus, useToast } from '../../../components';
import { useQuickRecord } from '../components/useQuickRecord';
import { ItemSheet } from '../components/ItemSheet';
import { ItemView, itemViews, locationNodes } from '../data';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { ItemIcon } from '../../../components/ItemIcon';
import { Icon } from '../../../components/Icon';
import { usageText } from '@home/shared';
import { usageViews } from '../usage';
import { dueViews } from '../../../data/history';
import { UsedUpSheet } from '../components/UsedUpSheet';
import { LocationTree } from '../components/LocationTree';
import { useToday } from '../../../data/today';

type Filter = 'Consumable' | 'Asset';
type View3 = 'all' | 'locations' | 'low';
const isView = (v: unknown): v is View3 => v === 'all' || v === 'locations' || v === 'low';

export default function Items() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ add?: string; view?: string }>();
  const { sync, mutate } = useSession();
  const [filter, setFilter] = useState<Filter>('Consumable');
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<{ open: boolean; editing: ItemView | null }>({ open: false, editing: null });
  const [confirm, setConfirm] = useState<ItemView | null>(null);
  const [usedUp, setUsedUp] = useState<ItemView | null>(null);
  // 一步用掉／入庫（3 秒內連按合併）、左滑加採購（#62）
  const quick = useQuickRecord({ aboveNav: true });

  useEffect(() => {
    if (params.add) setSheet({ open: true, editing: null });
  }, [params.add]);
  // #63 頂部切換：全部／依位置（含位置管理，原「位置」分頁）／快用完
  const [view, setView] = useState<View3>(isView(params.view) ? params.view : 'all');
  useEffect(() => { if (isView(params.view)) setView(params.view); }, [params.view]);

  const nodes = useMemo(() => locationNodes(sync), [sync]);
  const everything = useMemo(() => itemViews(sync), [sync]);
  // 已丟棄、已轉賣的設備移到「紀錄 → 丟棄與替換」
  const retired = everything.filter((i) => i.asset && (i.asset.status === 'Disposed' || i.asset.status === 'Sold'));
  const all = useMemo(() => everything.filter((i) => !(i.asset && (i.asset.status === 'Disposed' || i.asset.status === 'Sold'))), [everything]);
  const term = q.trim().toLowerCase().replace(/^#/, '');
  const today = useToday();
  const usage = useMemo(() => new Map(usageViews(sync, today).map((u) => [u.item.id, u.usage])), [sync, today]);
  const lowList = all.filter((i) => i.trackingType === 'Consumable' && (i.low || i.stock <= 0 || usage.get(i.id)?.state === 'soon'));
  const matches = (i: ItemView) => !term || i.name.toLowerCase().includes(term) || i.tags.some((g) => g.toLowerCase().includes(term));
  const list = view === 'low' ? lowList.filter(matches) : all.filter((i) => i.trackingType === filter && matches(i));
  const placeOf = (i: ItemView) => i.asset?.locationId ?? i.defaultLocationId ?? null;
  // 到期總覽：效期、保養、保固（保固快到期時首頁沒有卡片，這裡是入口）
  const dueCount = useMemo(() => dueViews(sync, today).length, [sync, today]);

  const removeConsumable = (i: ItemView) => {
    mutate(mutations.deleteItem(i));
    toast.show({ aboveNav: true, message: `已刪除「${i.name}」`, onUndo: async () => mutate(mutations.restoreItem(i)) });
  };

  const renderRow = (i: ItemView) => (
    <SwipeRow
      key={i.id}
      id={i.id}
      testID={`item-${i.name}`}
      onPress={() => router.push(i.trackingType === 'Asset' ? `/asset/${i.id}` : `/item/${i.id}`)}
      actions={i.trackingType === 'Consumable' ? [
        { label: '加採購', icon: 'shopping', color: t.accent, onPress: () => quick.addShopping(i) },
        { label: '編輯', icon: 'edit', onPress: () => setSheet({ open: true, editing: i }) },
        { label: '刪除', icon: 'delete', onPress: () => removeConsumable(i) },
      ] : [
        { label: '編輯', icon: 'edit', onPress: () => setSheet({ open: true, editing: i }) },
        { label: '刪除', icon: 'delete', onPress: () => setConfirm(i) },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <ItemIcon item={i} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{i.name}</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>
            {[locationPath(nodes, i.asset?.locationId ?? i.defaultLocationId), ...i.tags.map((g) => `#${g}`)].filter(Boolean).join('・') || '未指定位置'}
          </Text>
          {i.trackingType === 'Consumable' && usage.get(i.id) && usage.get(i.id)!.state !== 'unknown' && usage.get(i.id)!.reports > 0 ? (
            <Text style={[t.type.caption, { color: usage.get(i.id)!.state === 'ok' ? t.c.ink2 : usage.get(i.id)!.state === 'soon' ? t.c.warning : t.c.danger }]} numberOfLines={1} testID={`usage-${i.name}`}>
              {usageText(usage.get(i.id)!, i.baseUnit).replace(/^剩 [^・]+・/, '')}
            </Text>
          ) : null}
        </View>
        {i.trackingType === 'Consumable' ? (
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <QuickStepper label={formatQuantity(i.stock, i.baseUnit, i.conversions)} name={i.name} minusDisabled={i.stock <= 0} onMinus={() => quick.step(i, 'use')} onPlus={() => quick.step(i, 'in')} testID={`quick-${i.name}`} />
            {i.low ? <Badge label="低庫存" tone="warning" /> : usage.get(i.id)?.state === 'soon' ? <Badge label="快用完" tone="warning" /> : null}
            {i.stock > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`${i.name}用完了`} onPress={() => setUsedUp(i)} hitSlop={6} testID={`usedup-open-${i.name}`}
                style={{ borderWidth: 1, borderColor: t.c.fieldBorder, borderRadius: t.radius.sm, paddingHorizontal: 8, paddingVertical: 2 }}>
                <Text style={[t.type.caption, { color: t.c.ink2 }]}>用完了</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            {i.asset && i.asset.status !== 'InUse' ? <Badge label={ASSET_STATUS_LABEL[i.asset.status]} /> : null}
            {i.nextDueAt && i.nextDueAt <= today ? <Badge label="該保養了" tone="info" /> : null}
            {i.missingDocs.length ? <Badge label={`憑證缺 ${i.missingDocs.length} 項`} tone="pending" /> : <Badge label="憑證齊全" tone="ok" />}
          </View>
        )}
      </View>
    </SwipeRow>
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.bg }}>
      {/* 物品可能很多：清單用 FlatList，只畫看得到的部分 */}
      <SwipeGroup>
        <FlatList
          data={view === 'locations' ? [] : list}
          keyExtractor={(i) => i.id}
          renderItem={({ item }) => renderRow(item)}
          initialNumToRender={30}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: fabClearance(t), gap: t.space[3] }}
          ListHeaderComponent={
            <View style={{ gap: t.space[3] }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink, flex: 1 }]}>物品</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], marginRight: t.space[3] }}>
                  <HeaderAction icon="history" label="紀錄" onPress={() => router.push('/history')} testID="items-history" />
                  <HeaderAction icon="expiry" label="到期" tone={dueCount ? 'warning' : 'ink'} badge={dueCount ? String(dueCount) : undefined} accessibilityLabel={dueCount ? `到期 ${dueCount} 項` : '到期'} onPress={() => router.push('/due')} testID="items-due" />
                </View>
                <SyncStatus />
              </View>
              {/* issue 226：居家倉管的主紙是冰箱上的便條；有快用完的耗材才貼 */}
              {view === 'all' && lowList.length ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`今天記得：${lowList.length} 樣快用完，看清單`} onPress={() => setView('low')} testID="items-note" style={{ marginTop: t.space[2], marginBottom: t.space[1] }}>
                  <Paper variant="note">
                    <PaperText kind="muted">今天記得</PaperText>
                    <PaperText kind="display" numberOfLines={2}>{lowList.slice(0, 3).map((i) => i.name).join('、')}{lowList.length > 3 ? ` 等 ${lowList.length} 樣` : ''}快用完了</PaperText>
                  </Paper>
                </Pressable>
              ) : null}
              <SegmentedControl value={view} onChange={setView} options={[{ value: 'all', label: '全部' }, { value: 'locations', label: '依位置' }, { value: 'low', label: lowList.length ? `快用完・${lowList.length}` : '快用完' }]} testID="items-view" />
              {view === 'locations' ? (
                <LocationTree renderItems={(loc) => {
                  const here = all.filter((i) => placeOf(i) === loc);
                  if (!here.length) return null;
                  return (
                    <View style={{ gap: t.space[2], marginLeft: loc ? t.space[4] : 0 }} testID={loc ? undefined : 'loc-unplaced'}>
                      {!loc ? <Text style={[t.type.label, { color: t.c.muted }]}>未指定位置・{here.length}</Text> : null}
                      {here.map((i) => (
                        <Pressable key={i.id} accessibilityRole="button" onPress={() => router.push(i.trackingType === 'Asset' ? `/asset/${i.id}` : `/item/${i.id}`)} testID={`loc-item-${i.name}`}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch, paddingHorizontal: t.space[3], borderRadius: t.radius.md, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}>
                          <ItemIcon item={i} size={24} />
                          <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]} numberOfLines={1}>{i.name}</Text>
                          <Text style={[t.type.caption, { color: t.c.muted }]}>{i.trackingType === 'Consumable' ? formatQuantity(i.stock, i.baseUnit, i.conversions) : '設備'}</Text>
                        </Pressable>
                      ))}
                    </View>
                  );
                }} />
              ) : (<>
              <FormField label="" value={q} onChangeText={setQ} placeholder="搜尋名稱或 #標籤" testID="items-search" />
              {view === 'all' ? <SegmentedControl value={filter} onChange={setFilter} options={[{ value: 'Consumable', label: `耗材・${all.filter((i) => i.trackingType === 'Consumable').length}` }, { value: 'Asset', label: `設備・${all.filter((i) => i.trackingType === 'Asset').length}` }]} testID="items-filter" /> : null}
              {list.length && (view === 'low' || filter === 'Consumable') ? <Text style={[t.type.caption, { color: t.c.muted }]}>「−」用掉 1 個、「＋」入庫 1 個</Text> : null}
              {!list.length && view === 'low' ? (
                <EmptyState icon="done" testID="items-low-empty" text="沒有快用完的耗材。低於安全存量或推估快用完的會列在這裡。" />
              ) : !list.length ? (
                term ? (
                  <EmptyState icon="search" text="沒有符合的物品，試試其他關鍵字或切換耗材／設備。" />
                ) : (
                  <EmptyState
                    icon={filter === 'Asset' ? 'asset' : 'consumable'}
                    text={filter === 'Asset' ? '還沒有設備，例：客廳冷氣。家電、3C 加進來後，可以記錄保養並留存保固憑證。按右下 ＋ 新增。' : '還沒有耗材，例：衛生紙。加進來後，低於安全存量會提醒你補貨。按右下 ＋ 新增。'}
                  />
                )
              ) : null}
              </>)}
            </View>
          }
          ListFooterComponent={view === 'locations' ? undefined : (<>
            {view === 'all' && filter === 'Asset' && retired.length && !term ? (
              <Pressable accessibilityRole="button" onPress={() => router.push('/history?tab=disposal')} testID="items-retired" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: t.space[2] }}>
                <Text style={[t.type.control, { color: t.c.ink2 }]}>已丟棄或轉賣 {retired.length} 項</Text>
                <Icon name="forward" size={16} color={t.c.ink2} />
              </Pressable>
            ) : null}
          </>)}
        />
      </SwipeGroup>
      <Fab label="新增物品" onPress={() => setSheet({ open: true, editing: null })} testID="items-add" />
      <ItemSheet visible={sheet.open} editing={sheet.editing} onClose={() => setSheet({ open: false, editing: null })} onSaved={(m) => toast.show({ aboveNav: true, message: m })} />
      <ConfirmDialog
        visible={!!confirm}
        title={`刪除「${confirm?.name ?? ''}」？`}
        message="刪除會連同保養紀錄與憑證一起隱藏。如果設備壞了或送人，改用「丟棄」可以保留歷史紀錄。"
        confirmLabel="刪除"
        alternative={{
          label: '改為丟棄並保留紀錄',
          onPress: () => {
            const m = confirm?.asset ? mutations.assetEvent(sync, confirm.asset, { type: 'Dispose', eventDate: today, description: '從物品清單丟棄' }) : null;
            if (m && typeof m !== 'string') {
              mutate(m);
              toast.show({ aboveNav: true, message: `已將「${confirm?.name}」標記為丟棄`, onUndo: async () => mutate(m.undo) });
            }
            setConfirm(null);
          },
        }}
        onConfirm={() => {
          const i = confirm!;
          mutate(mutations.deleteItem(i));
          toast.show({ aboveNav: true, message: `已刪除「${i.name}」`, onUndo: async () => mutate(mutations.restoreItem(i)) });
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      />
      <UsedUpSheet item={usedUp} onClose={() => setUsedUp(null)} onDone={(message, undo) => toast.show({ aboveNav: true, message, onUndo: async () => undo() })} />
    </SafeAreaView>
  );
}
