import { addDays, cachedDraws, formatNtd, ledgerCategory, matchInvoice, paymentName, periodOf, PRIZES } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, ConfirmDialog, DateField, EmptyState, FormField, isIsoDate, useToast } from '../../../../components';
import { formatDate } from '../../../../components/DateField';
import { Icon, IconTile, type IconName } from '../../../../components/Icon';
import { itemViews } from '../../data';
import { lifeFetcher } from '../../../life/data';
import { isModuleOn } from '../../../../data/modules';
import { mutations } from '../../../../data/mutations';
import { purchaseDetail, SOURCE_LABEL, type PurchaseLineResult } from '../../purchases';
import { useSession } from '../../../../data/session';
import { liveRows } from '../../../../data/sync';
import { useTheme } from '../../../../theme';
import { useToday } from '../../../../data/today';

const KIND_ICON: Record<PurchaseLineResult['kind'], IconName> = { consumable: 'box', asset: 'asset', ledger: 'sell' };
const QUICK_DAYS = [3, 7, 14];
const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 這次採購：抬頭、每一項放到哪裡、庫存變成多少；可補效期、對應物品、修改帳目、撤銷 */
export default function PurchaseDetailScreen() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ id: string; done?: string; secs?: string }>();
  const { sync, mutate } = useSession();
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const d = useMemo(() => purchaseDetail(sync, params.id, (id) => (id ? members.get(id) ?? null : null)), [sync, params.id, members]);
  // #49 發票對獎：生活資訊有中獎號碼時，在這次採購標示中獎（只在手機上比對）
  const [prize, setPrize] = useState<string | null>(null);
  const lifeOn = isModuleOn(sync, 'life');
  useEffect(() => {
    const no = d?.invoiceNumber;
    if (!no || !lifeOn) { setPrize(null); return; }
    void cachedDraws(lifeFetcher).then((draws) => {
      const draw = draws.find((x) => x.period === periodOf(d.date.slice(0, 10)));
      const m = draw ? matchInvoice(no, draw) : null;
      setPrize(m ? `中獎・${PRIZES[m.prize].label} ${formatNtd(m.amount)}` : draw ? '沒中' : null);
    }).catch(() => setPrize(null));
  }, [d?.invoiceNumber, d?.date, lifeOn]);
  const [expiryFor, setExpiryFor] = useState<PurchaseLineResult | null>(null);
  const [days, setDays] = useState<number | 'custom'>(7);
  const [custom, setCustom] = useState('');
  const [mapFor, setMapFor] = useState<PurchaseLineResult | null>(null);
  const [picking, setPicking] = useState(false);
  const [pq, setPq] = useState('');
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [error, setError] = useState<string>();
  const today = useToday();
  const items = useMemo(() => itemViews(sync).filter((i) => !(i.asset && (i.asset.status === 'Disposed' || i.asset.status === 'Sold'))), [sync]);
  // 撤銷後仍留在這頁，提供復原
  const deleted = !d ? (sync.entities.purchase?.[params.id] as { isDeleted?: boolean; operationId?: string } | undefined) : undefined;

  // 剛完成：完成式提示列，可直接復原
  const shown = useRef(false);
  useEffect(() => {
    if (!d || params.done !== '1' || shown.current) return;
    shown.current = true;
    const parts = [d.counts.stocked ? `入庫 ${d.counts.stocked} 項` : null, d.counts.assets ? `新增設備 ${d.counts.assets} 項` : null, d.total ? `記帳 ${formatNtd(d.total)}` : d.pendingAmount ? '金額待補' : null].filter(Boolean);
    const op = d.operationId;
    toast.show({ message: `已完成採購${parts.length ? `・${parts.join('・')}` : ''}${params.secs ? `（${params.secs} 秒）` : ''}`, onUndo: async () => mutate(mutations.undoPurchase(sync, op)) });
  }, [d, params.done]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) {
    const op = deleted?.isDeleted ? deleted.operationId : undefined;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4], paddingTop: t.space[6] }}>
        <BackHeader title="這次採購" />
        {op ? (
          <EmptyState icon="undo" testID="purchase-undone" text="這次採購已撤銷，入庫、設備與帳目都已移除。" actionLabel="復原這次採購" actionIcon="undo" onAction={() => {
            const m = mutations.restorePurchase(sync, op);
            if (typeof m === 'string') return toast.show({ message: m });
            mutate(m);
            toast.show({ message: '已復原這次採購' });
          }} />
        ) : (
          <EmptyState text="找不到這次採購，可能已被刪除。" actionLabel="看採購紀錄" actionIcon="receipt" onAction={() => router.replace('/purchase')} />
        )}
      </SafeAreaView>
    );
  }

  const time = new Date(d.createdAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' });
  const sameDay = new Date(d.createdAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }) === d.date;
  const used = d.lines.filter((l) => l.stock && l.stock.usedSince > 0);
  const expiryDate = days === 'custom' ? custom : addDays(today, days);
  const results = pq.trim() ? items.filter((i) => i.name.includes(pq.trim())) : items;

  const saveExpiry = () => {
    if (!expiryFor?.itemId) return;
    if (!isIsoDate(expiryDate)) return setError('請輸入正確的日期');
    const m = mutations.setPurchaseExpiry(sync, d.operationId, expiryFor.itemId, expiryDate);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: `已補上「${expiryFor.name}」效期 ${formatDate(expiryDate)}`, onUndo: async () => mutate(m.revert) });
    setExpiryFor(null);
  };
  const map = (target: Parameters<typeof mutations.mapPurchaseLine>[2]) => {
    if (!mapFor) return;
    const m = mutations.mapPurchaseLine(sync, mapFor.id, target);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: target.kind === 'noStock' ? `「${mapFor.name}」維持只記帳，以後不再詢問` : `已將「${mapFor.name}」入庫`, onUndo: async () => mutate(m.revert) });
    setMapFor(null);
  };
  const undo = () => {
    setConfirmUndo(false);
    const op = d.operationId;
    mutate(mutations.undoPurchase(sync, op));
    toast.show({ message: '已撤銷這次採購', onUndo: async () => { const m = mutations.restorePurchase(sync, op); if (typeof m !== 'string') mutate(m); } });
  };

  const lineResult = (l: PurchaseLineResult) => {
    if (l.kind === 'consumable') {
      if (!l.stock) return <Text style={[t.type.caption, { color: t.c.muted }]}>入庫已撤銷</Text>;
      const s = l.stock;
      return (
        <>
          <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`line-result-${l.name}`}>
            +{qty(l.quantity)} {l.unit}{l.unit !== s.baseUnit ? `（${qty(s.quantityBase)} ${s.baseUnit}）` : ''}・{s.location || '未指定位置'}・庫存 {qty(s.before)} → {qty(s.after)} {s.baseUnit}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap' }}>
            {s.expiryMissing ? <Badge label="未填效期" tone="warning" /> : null}
            {s.expiryDate ? <Text style={[t.type.caption, { color: t.c.muted }]}>到期 {formatDate(s.expiryDate)}</Text> : null}
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { setError(undefined); setDays(7); setCustom(''); setExpiryFor(l); }} testID={`line-expiry-${l.name}`}>
              <Text style={[t.type.control, { color: t.accent }]}>{s.expiryDate ? '修改效期' : '補效期'}</Text>
            </Pressable>
            {l.shoppingDone ? <Badge label="採購清單已完成" tone="ok" /> : null}
          </View>
        </>
      );
    }
    if (l.kind === 'asset') {
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap' }}>
          <Text style={[t.type.caption, { color: t.c.ink2 }]}>{l.asset ? `新增設備${l.asset.count > 1 ? ` ${l.asset.count} 台` : ''}・${l.asset.warrantyUntil ? `保固到 ${l.asset.warrantyUntil.replace(/-/g, '/')}` : '未填保固'}` : '設備已撤銷'}</Text>
          {l.asset ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push(`/asset/${l.asset!.assetItemId}`)}><Text style={[t.type.control, { color: t.accent }]}>看設備</Text></Pressable> : null}
        </View>
      );
    }
    if (l.noStock) return <Text style={[t.type.caption, { color: t.c.muted }]}>只記帳，不入庫</Text>;
    return (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { setError(undefined); setPicking(false); setPq(''); setMapFor(l); }} testID={`line-map-${l.name}`}>
        <Text style={[t.type.control, { color: t.accent }]}>對應到物品並入庫</Text>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title="這次採購" actions={<Badge label={SOURCE_LABEL[d.source]} tone={d.source === 'Invoice' ? 'info' : 'neutral'} />} />

        <Card testID="purchase-header">
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: t.space[3] }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{d.store || '未填商店'}</Text>
              {d.total != null ? <Text style={[t.type.display, { color: t.c.ink }]}>{formatNtd(d.total)}</Text> : <Badge label={d.personal ? '個人帳（金額只有本人看得到）' : '待補金額'} tone={d.personal ? 'neutral' : 'pending'} />}
            </View>
            <Badge label={`${d.category ? `${ledgerCategory(d.category).name}・` : ''}${d.personal ? '個人帳' : '共用帳'}`} tone="pending" />
          </View>
          <Kv label="日期" value={`${formatDate(d.date)}${sameDay ? ` ${time}` : ''}`} />
          {d.invoiceNumber ? <Kv label="發票號碼" value={`${d.invoiceNumber.slice(0, 2)}-${d.invoiceNumber.slice(2)}`} /> : null}
          {prize ? <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}><Badge label={prize} tone={prize === '沒中' ? 'neutral' : 'ok'} /></View> : null}
          <Kv label="付款" value={[paymentName(d.paymentMethod), d.createdByName].filter(Boolean).join('・')} />
          {d.ledgerEntryId ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[3] }}>
              <Text style={[t.type.body, { color: t.c.muted }]}>帳目</Text>
              <Pressable accessibilityRole="link" onPress={() => router.push(`/ledger?edit=${d.ledgerEntryId}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }} testID="purchase-entry">
                <Text style={[t.type.control, { color: t.accent }]}>{d.category ? ledgerCategory(d.category).name : '個人帳'}{d.total != null ? ` ${formatNtd(d.total)}` : ''}</Text>
                <Icon name="forward" size={16} color={t.accent} />
              </Pressable>
            </View>
          ) : <Kv label="帳目" value="已刪除（入庫不受影響）" />}
        </Card>

        <Card testID="purchase-lines" style={{ gap: 0 }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink, marginBottom: t.space[2] }]}>品項與入庫結果・{d.lines.length}</Text>
          {d.lines.map((l, i) => (
            <View key={l.id} testID={`pline-${l.name}`} style={{ flexDirection: 'row', gap: t.space[3], paddingVertical: t.space[3], borderTopWidth: i ? 1 : 0, borderTopColor: t.c.divider }}>
              <IconTile name={KIND_ICON[l.kind]} tint={l.kind === 'ledger' ? t.c.surfaceSubtle : t.c.inventoryTint} color={l.kind === 'ledger' ? t.c.muted : t.c.inventory} size={36} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{l.name}</Text>
                {l.sourceName && l.sourceName !== l.name ? <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={2}>{d.source === 'Invoice' ? '發票' : '收據'}：{l.sourceName}</Text> : null}
                {l.kind === 'ledger' && !l.noStock ? <Text style={[t.type.caption, { color: t.c.muted }]}>只記帳，沒有入庫</Text> : null}
                {lineResult(l)}
              </View>
              {l.amount != null ? <Text style={[t.type.body, { color: t.c.ink2 }]}>{formatNtd(l.amount)}</Text> : null}
            </View>
          ))}
        </Card>

        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          <Button label="修改金額或分類" variant="outline" size="md" disabled={!d.ledgerEntryId} onPress={() => router.push(`/ledger?edit=${d.ledgerEntryId}`)} style={{ flex: 1 }} testID="purchase-edit-entry" />
          <Button label="撤銷這次採購" icon="undo" variant="danger-outline" size="md" onPress={() => setConfirmUndo(true)} style={{ flex: 1 }} testID="purchase-undo" />
        </View>
        <Text style={[t.type.caption, { color: t.c.muted }]}>撤銷會一起移除入庫、設備與帳目（可以再復原）。</Text>
      </ScrollView>

      <ConfirmDialog
        visible={confirmUndo}
        title="撤銷這次採購？"
        message={`會移除${[d.counts.stocked ? ` ${d.counts.stocked} 項入庫` : '', d.counts.assets ? ` ${d.counts.assets} 項設備` : '', d.ledgerEntryId ? `${d.total ? ` ${formatNtd(d.total)}` : ''}帳目` : ''].filter(Boolean).join('、')}。${used.length ? `其中${used.map((l) => `「${l.name}」已用掉 ${qty(l.stock!.usedSince)} ${l.stock!.baseUnit}`).join('、')}，撤銷後庫存可能變成負的。` : ''}之後可以在這頁復原。`}
        confirmLabel="撤銷"
        onConfirm={undo}
        onCancel={() => setConfirmUndo(false)}
      />

      <BottomSheet visible={!!expiryFor} onClose={() => setExpiryFor(null)} title={`${expiryFor?.name ?? ''}的有效期限`} testID="expiry-sheet" footer={<Button label="儲存" block onPress={saveExpiry} testID="expiry-save" />}>
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          {QUICK_DAYS.map((n) => <Chip key={n} role="radio" label={`+${n} 天`} selected={days === n} onPress={() => setDays(n)} testID={`expiry-${n}`} />)}
          <Chip role="radio" label="自訂" selected={days === 'custom'} onPress={() => setDays('custom')} testID="expiry-custom" />
        </View>
        {days === 'custom' ? <DateField label="有效期限" value={custom} onChange={setCustom} quick={false} testID="expiry-date" /> : null}
        {isIsoDate(expiryDate) ? <Text style={[t.type.caption, { color: t.c.muted }]}>{formatDate(expiryDate)}・套用到這次買進的 {expiryFor ? `${qty(expiryFor.quantity)} ${expiryFor.unit}` : ''}</Text> : null}
        {error ? <Text accessibilityRole="alert" style={[t.type.caption, { color: t.c.danger }]}>{error}</Text> : null}
      </BottomSheet>

      <BottomSheet visible={!!mapFor} onClose={() => setMapFor(null)} title={`「${mapFor?.name ?? ''}」要對應哪個物品？`} testID="map-sheet">
        {!picking ? (
          <>
            <Option icon="box" label={`新增耗材「${mapFor?.name ?? ''}」並入庫 ${mapFor ? `${qty(mapFor.quantity)} ${mapFor.unit}` : ''}`} onPress={() => mapFor && map({ kind: 'new', name: mapFor.name })} testID="map-new" />
            <Option icon="search" label="從現有物品挑選" onPress={() => setPicking(true)} testID="map-pick" />
            <Option icon="sell" label="維持只記帳，以後也不要問" onPress={() => map({ kind: 'noStock' })} testID="map-nostock" />
          </>
        ) : (
          <>
            <FormField label="" value={pq} onChangeText={setPq} placeholder="搜尋物品" testID="map-search" />
            {results.slice(0, 20).map((i) => (
              <Pressable key={i.id} accessibilityRole="button" onPress={() => map({ kind: 'existing', itemId: i.id })} testID={`map-item-${i.name}`} style={{ minHeight: t.size.row, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>{i.name}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{i.trackingType === 'Asset' ? '設備' : `目前 ${qty(i.stock)} ${i.baseUnit}`}</Text>
              </Pressable>
            ))}
            {!results.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>沒有符合的物品</Text> : null}
          </>
        )}
        {error ? <Text accessibilityRole="alert" style={[t.type.caption, { color: t.c.danger }]}>{error}</Text> : null}
      </BottomSheet>
    </SafeAreaView>
  );
}

function Kv({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[3] }}>
      <Text style={[t.type.body, { color: t.c.muted }]}>{label}</Text>
      <Text style={[t.type.body, { color: t.c.ink, flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}

function Option({ icon, label, onPress, testID }: { icon: IconName; label: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch, borderWidth: 1, borderColor: t.c.fieldBorder, borderRadius: t.radius.md, paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
      <Icon name={icon} size={20} color={t.c.ink2} />
      <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}
