import { formatQuantity, groupByMonth, locationPath, todayTaipei, toBase, usageText } from '@home/shared';
import { useLairen } from '../../../../features/Lairen';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, DateField, EmptyState, FormField, isIsoDate, MonthHeader, Section, Stepper, SwipeGroup, SwipeRow, useToast } from '../../../../components';
import { barcodesOf } from '../../../../data/history';
import { formatDate } from '../../../../components/DateField';
import { ItemSheet } from '../../components/ItemSheet';
import { LocationPicker } from '../../components/LocationPicker';
import { batchViews, itemViews, locationNodes, transactionsOf } from '../../data';
import { mutations } from '../../../../data/mutations';
import { liveRows } from '../../../../data/sync';
import { useSession } from '../../../../data/session';
import { useTheme } from '../../../../theme';
import { CircleShareSection } from '../../components/circles/CircleShareSection';
import { LentBanner } from '../../components/circles/LentBanner';
import { ItemIcon } from '../../../../components/ItemIcon';
import { Icon } from '../../../../components/Icon';
import { UsedUpSheet } from '../../components/UsedUpSheet';
import { usageOf } from '../../usage';
import { itemPurchaseHistory, purchaseIdByOperation } from '../../purchases';
import { formatNtd } from '@home/shared';

type TxKind = 'Use' | 'In' | 'Discard' | 'Adjust';
const KIND_LABEL: Record<TxKind, string> = { Use: '用掉', In: '入庫', Discard: '丟棄', Adjust: '盤點調整' };
const UNDO_MS = 10 * 60 * 1000;

/** 耗材詳情：高頻動作（用掉／入庫）置頂；單位切換；批次 FEFO；異動可追溯來源 */
export default function ItemDetail() {
  const t = useTheme();
  // ＃107：物品頁的「問來人」開面板（情境：這個物品）
  const lairen = useLairen();
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sync, mutate, me } = useSession();
  const item = useMemo(() => itemViews(sync).find((i) => i.id === id), [sync, id]);
  const nodes = useMemo(() => locationNodes(sync), [sync]);
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const [unit, setUnit] = useState<string | null>(null);
  const [sheet, setSheet] = useState<TxKind | null>(null);
  const [qty, setQty] = useState(1);
  const [qtyUnit, setQtyUnit] = useState('');
  const [expiry, setExpiry] = useState('');
  const [loc, setLoc] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const codes = useMemo(() => barcodesOf(sync, id), [sync, id]);
  const [batchEdit, setBatchEdit] = useState<{ id: string; expiry: string } | null>(null);
  const [edit, setEdit] = useState(false);
  const [usedUp, setUsedUp] = useState(false);

  if (!item || item.trackingType !== 'Consumable') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4], paddingTop: t.space[6] }}>
        <BackHeader title="物品" />
        <EmptyState text="找不到這個物品，可能已被刪除。" actionLabel="回到物品清單" actionIcon="back" onAction={() => router.replace('/items')} />
      </SafeAreaView>
    );
  }
  const batches = batchViews(sync, item.id);
  const usage = usageOf(sync, item, todayTaipei());
  const txs = transactionsOf(sync, item.id);
  const bought = itemPurchaseHistory(sync, item.id);
  const units = [item.baseUnit, ...item.conversions.map((c) => c.unitName)];
  const shownUnit = unit && units.includes(unit) ? unit : item.baseUnit;

  const open = (k: TxKind) => {
    setSheet(k);
    setQty(1);
    setQtyUnit(item.baseUnit);
    setExpiry('');
    setLoc(item.defaultLocationId);
    setError(undefined);
  };

  const submit = () => {
    if (!sheet) return;
    if (sheet === 'In' && expiry && !isIsoDate(expiry)) return setError('請輸入正確的日期');
    if (qty === 0) return setError('數量不可為 0');
    const m = mutations.transaction(sync, item, { type: sheet, quantity: qty, unit: qtyUnit, expiryDate: sheet === 'In' ? expiry || null : undefined, locationId: sheet === 'In' ? loc : undefined, reason: sheet === 'Adjust' ? '盤點' : null });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    const txId = m.txId;
    const base = toBase(Math.abs(qty), item.baseUnit, item.conversions, qtyUnit) ?? 0;
    toast.show({
      message: `已${KIND_LABEL[sheet]}「${item.name}」${Math.abs(qty)} ${qtyUnit}${qtyUnit !== item.baseUnit ? `（${base} ${item.baseUnit}）` : ''}${sheet === 'In' && item.trackExpiry && !expiry ? '・效期待補' : ''}`,
      onUndo: async () => mutate(mutations.undoTransaction(sync, txId)),
    });
    setSheet(null);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], gap: t.space[4], paddingBottom: 40 }}>
        <BackHeader title={item.name} actions={[{ icon: 'assistant', label: '問來人', onPress: () => lairen.open() }, { icon: 'edit', label: '編輯', onPress: () => setEdit(true) }]} />
        <LentBanner itemId={item.id} />

        <View style={{ backgroundColor: t.accentTint, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[3] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
            <ItemIcon item={item} size={48} />
            <Text testID="stock-display" style={[t.type.display, { color: t.c.inventoryStrong }]}>{formatQuantity(item.stock, item.baseUnit, item.conversions, shownUnit)}</Text>
            {item.low ? <Badge label="低庫存" tone="warning" /> : null}
          </View>
          {units.length > 1 ? (
            <View style={{ flexDirection: 'row', gap: t.space[2] }} accessibilityRole="radiogroup">
              {units.map((u) => <Chip key={u} role="radio" label={u} selected={shownUnit === u} onPress={() => setUnit(u)} testID={`unit-${u}`} />)}
            </View>
          ) : null}
          <Text style={[t.type.caption, { color: t.c.ink2 }]}>
            {item.safetyStock != null ? `安全存量 ${item.safetyStock} ${item.baseUnit}・` : ''}
            {locationPath(nodes, item.defaultLocationId) || '未指定位置'}
          </Text>
          {usage.state !== 'out' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Icon name="expiry" size={16} color={usage.state === 'soon' ? t.c.warning : t.c.ink2} />
              <Text style={[t.type.caption, { color: usage.state === 'soon' ? t.c.warning : t.c.ink2, flex: 1 }]} testID="usage-text">
                {usage.state === 'unknown' ? `用完時補登一下，再 ${usage.need} 次就能推估什麼時候用完` : usageText(usage, item.baseUnit).replace(/^剩 [^・]+・/, '')}
              </Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            {item.stock > 0 ? <Button label="用完了" onPress={() => setUsedUp(true)} style={{ flex: 1 }} testID="usedup-open" /> : null}
            <Button label="入庫" variant="outline" onPress={() => open('In')} style={{ flex: 1 }} testID="tx-in" />
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[4], flexWrap: 'wrap' }}>
            <Pressable accessibilityRole="button" onPress={() => open('Use')} hitSlop={8} testID="tx-use"><Text style={[t.type.control, { color: t.c.ink2 }]}>用掉指定數量</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => open('Discard')} hitSlop={8}><Text style={[t.type.control, { color: t.c.ink2 }]}>丟棄過期品</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => open('Adjust')} hitSlop={8} testID="tx-adjust"><Text style={[t.type.control, { color: t.c.ink2 }]}>盤點調整</Text></Pressable>
          </View>
        </View>

        <Section title={`批次・${batches.length}`} right={<Text style={[t.type.caption, { color: t.c.muted }]}>用掉時先扣最早到期</Text>}>
          {!batches.length ? <EmptyState icon="box" text="目前沒有庫存。入庫後會依批次記錄效期與位置。" /> : null}
          {batches.map((b, idx) => (
            <Pressable key={b.id} accessibilityRole="button" onPress={() => item.trackExpiry && setBatchEdit({ id: b.id, expiry: b.expiryDate ?? '' })} testID={`batch-${idx}`}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', padding: t.space[3] }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{formatQuantity(b.remaining, item.baseUnit, item.conversions)}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{locationPath(nodes, b.locationId) || '未指定位置'}・入庫 {b.createdAt.slice(0, 10).replace(/-/g, '/')}</Text>
                </View>
                {item.trackExpiry ? (b.expiryDate ? <Text style={[t.type.label, { color: t.c.ink2 }]}>到期 {formatDate(b.expiryDate)}</Text> : <Badge label="效期待補" tone="pending" />) : null}
                {idx === 0 && batches.length > 1 ? <Badge label="先用" tone="ok" /> : null}
              </Card>
            </Pressable>
          ))}
        </Section>

        <CircleShareSection itemId={item.id} itemName={item.name} />

        <Section title="異動紀錄" right={<Pressable accessibilityRole="button" onPress={() => router.push('/history')} hitSlop={8} testID="item-history-all"><Text style={[t.type.control, { color: t.accent }]}>全家紀錄</Text></Pressable>}>
          {!txs.length ? <EmptyState icon="repeat" text="還沒有異動。入庫、用掉、丟棄都會記在這裡。" /> : null}
          {txs.slice(0, 30).map((x) => {
            const purchaseId = x.type === 'In' ? purchaseIdByOperation(sync, x.operationId) : null;
            const canUndo = !purchaseId && x.createdBy === me?.id && Date.now() - Date.parse(x.createdAt) < UNDO_MS;
            return (
              <Pressable key={x.id} testID="tx-row" disabled={!purchaseId} accessibilityRole={purchaseId ? 'button' : undefined} onPress={() => purchaseId && router.push(`/purchase/${purchaseId}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2], borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>
                    {KIND_LABEL[x.type]} {x.inputQuantity > 0 && x.type !== 'In' ? '+' : ''}{x.type === 'In' ? '+' : ''}{x.inputQuantity} {x.inputUnit}
                  </Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>
                    {new Date(x.createdAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}・{x.createdBy ? members.get(x.createdBy) ?? '家人' : '我'}
                    {x.reason ? `・${x.reason}` : ''}
                  </Text>
                </View>
                {x.sourceMessageId ? <Badge label="AI 對話" tone="info" /> : null}
                {canUndo ? (
                  <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { mutate(mutations.undoTransaction(sync, x.id)); toast.show({ message: '已復原這筆異動' }); }}>
                    <Text style={[t.type.label, { color: t.accent }]}>復原</Text>
                  </Pressable>
                ) : null}
                {purchaseId ? <Icon name="forward" size={16} color={t.c.muted} /> : null}
              </Pressable>
            );
          })}
        </Section>

        {bought.entries.length ? (
          <Section title="購買紀錄" testID="item-purchases">
            {bought.recent.length >= 2 ? (
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 56 }} accessibilityLabel={`每${item.baseUnit}價格，近 ${bought.recent.length} 次`}>
                  {bought.recent.map((p, i) => (
                    <View key={i} style={{ flex: 1, height: `${Math.max(12, (p / Math.max(...bought.recent)) * 100)}%`, backgroundColor: i === bought.recent.length - 1 ? t.accent : t.accentTint, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                  ))}
                </View>
                {bought.latest != null ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={[t.type.body, { color: t.c.muted }]}>這次每{item.baseUnit}</Text>
                    <Text style={[t.type.body, { color: t.c.ink }]} testID="item-unit-price">
                      <Text style={t.type.bodyStrong}>{formatNtd(bought.latest)}</Text>
                      {bought.vsAverage != null && bought.vsAverage !== 0 ? `・比平均${bought.vsAverage < 0 ? '便宜' : '貴'} ${Math.abs(Math.round(bought.vsAverage * 100))}%` : ''}
                    </Text>
                  </View>
                ) : null}
                {bought.interval ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={[t.type.body, { color: t.c.muted }]}>多久買一次</Text>
                    <Text style={[t.type.body, { color: t.c.ink }]} testID="item-interval">約 {bought.interval.days} 天（推估，近 {bought.interval.count} 次）</Text>
                  </View>
                ) : null}
              </Card>
            ) : bought.interval ? (
              <Text style={[t.type.caption, { color: t.c.muted }]} testID="item-interval">約 {bought.interval.days} 天買一次（推估，近 {bought.interval.count} 次）</Text>
            ) : null}
            {bought.stores.length > 1 ? (
              <Card testID="item-stores">
                <View style={{ flexDirection: 'row' }}>
                  <Text style={[t.type.micro, { color: t.c.muted, flex: 1 }]}>商店</Text>
                  <Text style={[t.type.micro, { color: t.c.muted, width: 80, textAlign: 'right' }]}>最低每{item.baseUnit}</Text>
                  <Text style={[t.type.micro, { color: t.c.muted, width: 44, textAlign: 'right' }]}>次數</Text>
                </View>
                {bought.stores.map((st, i) => (
                  <View key={st.store} style={{ flexDirection: 'row' }}>
                    <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]} numberOfLines={1}>{st.store}</Text>
                    <Text style={[i === 0 ? t.type.bodyStrong : t.type.body, { color: i === 0 ? t.accent : t.c.ink, width: 80, textAlign: 'right' }]}>{formatNtd(st.min)}</Text>
                    <Text style={[t.type.body, { color: t.c.ink, width: 44, textAlign: 'right' }]}>{st.count}</Text>
                  </View>
                ))}
              </Card>
            ) : null}
            {groupByMonth(bought.entries.slice(0, 12), todayTaipei(), (e) => e.date, (e) => e.amount).map((g) => (
              <View key={g.month} testID={`item-purchase-month-${g.month}`}>
                <MonthHeader label={g.label} count={g.count} total={g.total || null} />
                {g.rows.map((e) => (
                  <Pressable key={`${e.purchaseId}-${e.quantity}-${e.unit}`} accessibilityRole="button" onPress={() => router.push(`/purchase/${e.purchaseId}`)} testID={`item-purchase-${e.date}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2], borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[t.type.body, { color: t.c.ink }]}>{Number(e.date.slice(5, 7))}/{e.date.slice(8)}・{e.store || '未填商店'}</Text>
                      <Text style={[t.type.caption, { color: t.c.muted }]}>{e.quantity} {e.unit}{e.baseQty != null && e.unit !== item.baseUnit ? `（${e.baseQty} ${item.baseUnit}）` : ''}{e.amount != null ? `・${formatNtd(e.amount)}` : '・金額待補'}</Text>
                    </View>
                    <Icon name="forward" size={16} color={t.c.muted} />
                  </Pressable>
                ))}
              </View>
            ))}
          </Section>
        ) : null}

        {codes.barcodes.length || codes.aliases.length ? (
          <Section title="條碼與發票品名" testID="item-codes">
            <SwipeGroup>
              {codes.barcodes.map((b) => (
                <SwipeRow key={b.id} id={b.id} testID={`code-${b.barcode}`} actions={[{ label: '解除', icon: 'delete', onPress: () => {
                  mutate(mutations.unbindBarcode(b.id));
                  toast.show({ message: `已解除條碼 ${b.barcode}`, onUndo: async () => mutate(mutations.restoreBarcode(b.id)) });
                } }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                    <Icon name="barcode" size={20} color={t.c.ink2} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{b.barcode}</Text>
                      <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>掃一次 = 1 {b.unit}{b.unit !== item.baseUnit && toBase(1, item.baseUnit, item.conversions, b.unit) ? `（${toBase(1, item.baseUnit, item.conversions, b.unit)} ${item.baseUnit}）` : ''}{b.productName ? `・${b.productName}` : ''}</Text>
                    </View>
                  </View>
                </SwipeRow>
              ))}
              {codes.aliases.map((a) => (
                <SwipeRow key={a.id} id={a.id} testID={`alias-${a.name}`} actions={[{ label: '移除', icon: 'delete', onPress: () => {
                  mutate(mutations.removeAlias(a.id));
                  toast.show({ message: `已移除發票品名「${a.name}」`, onUndo: async () => mutate(mutations.restoreAlias(a.id)) });
                } }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                    <Icon name="receipt" size={20} color={t.c.ink2} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={2}>{a.name}</Text>
                      <Text style={[t.type.caption, { color: t.c.muted }]}>發票品名・1 件 = {a.perUnit} {a.unit}・下次自動配對</Text>
                    </View>
                  </View>
                </SwipeRow>
              ))}
            </SwipeGroup>
            <Text style={[t.type.caption, { color: t.c.muted }]}>綁錯了可以左滑解除，下次掃到會重新詢問。</Text>
          </Section>
        ) : null}
      </ScrollView>

      <BottomSheet visible={!!sheet} onClose={() => setSheet(null)} title={`${sheet ? KIND_LABEL[sheet] : ''}・${item.name}`} footer={<Button label={sheet ? `${KIND_LABEL[sheet]} ${qty} ${qtyUnit}` : ''} block onPress={submit} testID="tx-submit" />} testID="tx-sheet">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Stepper value={qty} onChange={setQty} min={sheet === 'Adjust' ? -9999 : 1} testID="tx-qty" />
          <FormField label="" value={String(qty)} onChangeText={(v) => setQty(Number(v.replace(/[^\d.-]/g, '')) || 0)} keyboardType="numbers-and-punctuation" style={{ width: 90, textAlign: 'center' }} testID="tx-qty-input" />
        </View>
        {sheet === 'Adjust' ? <Text style={[t.type.caption, { color: t.c.muted }]}>正數為盤盈、負數為盤虧</Text> : null}
        {units.length > 1 ? (
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {units.map((u) => <Chip key={u} role="radio" label={u} selected={qtyUnit === u} onPress={() => setQtyUnit(u)} testID={`tx-unit-${u}`} />)}
          </View>
        ) : null}
        {qtyUnit !== item.baseUnit ? <Text style={[t.type.caption, { color: t.accent }]}>= {toBase(Math.abs(qty), item.baseUnit, item.conversions, qtyUnit)} {item.baseUnit}</Text> : null}
        {sheet === 'In' ? (
          <>
            {item.trackExpiry ? <DateField label="有效期限（可不填）" value={expiry} onChange={setExpiry} hint="不填會列入首頁「效期待補」" testID="tx-expiry" /> : null}
            <LocationPicker label="放在哪裡" value={loc} onChange={setLoc} />
          </>
        ) : null}
        {error ? <Text accessibilityRole="alert" style={[t.type.caption, { color: t.c.danger }]} testID="tx-error">{error}</Text> : null}
      </BottomSheet>

      <BottomSheet visible={!!batchEdit} onClose={() => setBatchEdit(null)} title="修改效期" footer={<Button label="儲存效期" block onPress={() => {
        if (!batchEdit) return;
        if (batchEdit.expiry && !isIsoDate(batchEdit.expiry)) return;
        mutate(mutations.updateBatch(batchEdit.id, { expiryDate: batchEdit.expiry || null }));
        toast.show({ message: batchEdit.expiry ? `已更新效期 ${formatDate(batchEdit.expiry)}` : '已清除效期' });
        setBatchEdit(null);
      }} />}>
        <DateField label="有效期限" value={batchEdit?.expiry ?? ''} onChange={(v) => setBatchEdit((b) => (b ? { ...b, expiry: v } : b))} />
      </BottomSheet>

      <ItemSheet visible={edit} editing={item} onClose={() => setEdit(false)} onSaved={(m) => toast.show({ message: m })} />
      <UsedUpSheet item={usedUp ? item : null} onClose={() => setUsedUp(false)} onDone={(message, undo) => toast.show({ message, onUndo: async () => undo() })} />
    </SafeAreaView>
  );
}
