import {
  classifyScan, formatNtd, formatQuantity, invoiceNeedsRight, mergeInvoiceRight, parseInvoiceLeft, toBase, type InvoiceParsed,
} from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, FormField, Notice, Stepper, useToast } from '../components';
import { PurchaseMetaEditor, usePurchaseMeta } from '../features/PurchaseMeta';
import { ScanCamera } from '../features/ScanCamera';
import { itemViews, type ItemView } from '../data/inventory';
import { shoppingViews } from '../data/ledger';
import { mutations } from '../data/mutations';
import { persist } from '../data/persist';
import { takeScanCodes } from '../data/handoff';
import { findAlias, findBarcode, findInvoice } from '../data/scan';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { useTheme } from '../theme';
import { Icon } from '../components/Icon';

type Action = 'In' | 'Use' | 'Shop';
interface Line { name: string; quantity: number; unitPrice: number; itemId: string | null; unit: string; perUnit: number; remember: boolean; auto: boolean }

/** 掃描：商品條碼（已綁定一次完成入庫／用掉／加採購，可連續掃描；新條碼歸檔）與電子發票（配對、去重、一次入庫＋記帳） */
export default function Scan() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, mutate, me, sealPersonal } = useSession();
  const items = useMemo(() => itemViews(sync), [sync]);
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const memberName = (id: string | null) => (id ? members.get(id) ?? '家人' : '家人');
  const [notice, setNotice] = useState<{ text: string; tone: 'danger' | 'info' } | null>(null);
  const [continuous, setContinuous] = useState(false);
  // 條碼
  const [bound, setBound] = useState<{ code: string; item: ItemView; unit: string } | null>(null);
  const [action, setAction] = useState<Action>('In');
  const [qty, setQty] = useState(1);
  const [fresh, setFresh] = useState<string | null>(null);
  const [freshQuery, setFreshQuery] = useState('');
  const [freshUnit, setFreshUnit] = useState('個');
  // 發票
  const [invoice, setInvoice] = useState<InvoiceParsed | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [store, setStore] = useState('');
  const [startedAt, setStartedAt] = useState(0);
  const [pickFor, setPickForRaw] = useState<number | null>(null);
  const [pickName, setPickName] = useState('');
  const { meta, setMeta, remember: rememberMeta } = usePurchaseMeta();
  const busy = !!bound || !!fresh || !!invoice;

  const openBound = (code: string, item: ItemView, unit: string) => {
    setBound({ code, item, unit });
    setQty(1);
  };

  /** 開啟發票確認（掃描或助手照片讀到的左側 QR，可一併帶入右側） */
  const openInvoice = async (left: string, rights: string[] = []) => {
    const parsed = parseInvoiceLeft(left);
    if (!parsed) return setNotice({ text: '看不懂這張發票的 QR Code，請重新對準左側 QR Code', tone: 'danger' });
    const inv = rights.reduce((acc, r) => mergeInvoiceRight(acc, r), parsed);
    const dup = findInvoice(sync, inv.number);
    if (dup) {
      const when = new Date(dup.createdAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return setNotice({ text: `發票 ${inv.number} 已在 ${when} 由${memberName(dup.createdBy)}登錄過，不會重複記帳`, tone: 'danger' });
    }
    setStartedAt(Date.now());
    setInvoice(inv);
    setLines(inv.lines.map((l) => matchLine(l, inv.sellerId)));
    setStore((await persist.read<string>(`seller.${inv.sellerId}`)) ?? '');
  };
  // 從助手照片讀到的電子發票 QR
  useEffect(() => {
    const codes = takeScanCodes();
    const left = codes?.find((c) => classifyScan(c) === 'invoiceLeft');
    if (left) void openInvoice(left, codes!.filter((c) => classifyScan(c) === 'invoiceRight'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onScan = async (text: string) => {
    setNotice(null);
    const kind = classifyScan(text);
    if (kind === 'invoiceLeft') {
      await openInvoice(text);
      return;
    }
    if (kind === 'invoiceRight') {
      if (!invoice) return setNotice({ text: '請先掃描發票左側的 QR Code', tone: 'info' });
      const merged = mergeInvoiceRight(invoice, text);
      setInvoice(merged);
      setLines((ls) => [...ls, ...merged.lines.slice(ls.length).map((l) => matchLine(l, merged.sellerId))]);
      return;
    }
    if (kind === 'barcode') {
      const b = findBarcode(sync, text);
      const item = b ? items.find((i) => i.id === b.itemId) : undefined;
      if (b && item) return openBound(text, item, b.unit);
      setFresh(text);
      setFreshQuery('');
      return;
    }
    setNotice({ text: '無法辨識這個代碼', tone: 'danger' });
  };

  /** 依「賣方＋品名」對應自動配對；未配對預設只記帳 */
  const matchLine = (l: { name: string; quantity: number; unitPrice: number }, sellerId: string): Line => {
    const a = findAlias(sync, sellerId, l.name);
    if (a && items.some((i) => i.id === a.itemId)) return { ...l, itemId: a.itemId, unit: a.unit, perUnit: a.perUnit, remember: false, auto: true };
    return { ...l, itemId: null, unit: '件', perUnit: 1, remember: true, auto: false };
  };

  const doBound = () => {
    if (!bound) return;
    const { item, unit } = bound;
    if (action === 'Shop') {
      mutate(mutations.addShopping({ itemId: item.id, name: item.name, quantity: qty, unit }));
      toast.show({ message: `已加入採購清單「${item.name}」${qty} ${unit}` });
    } else {
      const m = mutations.transaction(sync, item, { type: action, quantity: qty, unit, reason: '掃描' });
      if (typeof m === 'string') return setNotice({ text: m, tone: 'danger' });
      mutate(m);
      const base = toBase(qty, item.baseUnit, item.conversions, unit);
      toast.show({ message: `已${action === 'In' ? '入庫' : '用掉'}「${item.name}」${qty} ${unit}${unit !== item.baseUnit ? `（${base} ${item.baseUnit}）` : ''}`, onUndo: async () => mutate(mutations.undoTransaction(sync, m.txId)) });
    }
    setBound(null);
    if (!continuous) setNotice({ text: '完成。可以繼續掃下一個。', tone: 'info' });
  };

  const bindTo = (item: ItemView, unit: string) => {
    if (!fresh) return;
    mutate(mutations.bindBarcode(fresh, item.id, unit, null));
    toast.show({ message: `已將條碼綁定到「${item.name}」` });
    const code = fresh;
    setFresh(null);
    openBound(code, item, unit);
    setAction('In');
  };
  const createAndBind = () => {
    if (!fresh || !freshQuery.trim()) return;
    const m = mutations.createConsumable({ name: freshQuery.trim(), baseUnit: freshUnit.trim() || '個', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] });
    mutate(m);
    mutate(mutations.bindBarcode(fresh, m.ids!.itemId, freshUnit.trim() || '個', null));
    toast.show({ message: `已建立「${freshQuery.trim()}」並綁定條碼` });
    setFresh(null);
    setNotice({ text: `再掃一次「${freshQuery.trim()}」即可入庫`, tone: 'info' });
  };

  const saveInvoice = () => {
    if (!invoice) return;
    const pending = shoppingViews(sync, () => '');
    const m = mutations.saveInvoice(sync, {
      invoice, store: store.trim(), paymentMethod: meta.paymentMethod, ownerUserId: meta.personal ? me?.id ?? null : null, seal: sealPersonal,
      lines: lines.map((l) => ({ ...l, shoppingListItemId: l.itemId ? pending.find((p) => p.itemId === l.itemId)?.id ?? null : null })),
    }, memberName);
    if (typeof m === 'string') return setNotice({ text: m, tone: 'danger' });
    mutate(m);
    if (store.trim()) persist.write(`seller.${invoice.sellerId}`, store.trim()).catch(() => {});
    rememberMeta({ ...meta, store: store.trim() });
    const secs = Math.round((Date.now() - startedAt) / 1000);
    setInvoice(null);
    setLines([]);
    // 直接開「這次採購」：看每一項入庫到哪裡、庫存變成多少，也能在那裡撤銷
    router.push(`/purchase/${m.purchaseId}?done=1&secs=${secs}`);
  };

  const setPickFor = (i: number | null) => {
    if (i !== null) setPickName(lines[i]?.name ?? '');
    setPickForRaw(i);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], gap: t.space[4], paddingBottom: 40 }}>
        <BackHeader title={invoice ? '登錄發票' : '掃描'} />
        {!invoice ? (
          <>
            <ScanCamera onScan={onScan} paused={busy} />
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>連續掃描</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>已綁定的條碼確認後直接掃下一個</Text>
              </View>
              <Switch value={continuous} onValueChange={setContinuous} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="連續掃描" testID="scan-continuous" />
            </View>
            <Text style={[t.type.caption, { color: t.c.muted }]}>可以掃商品條碼，或電子發票左側的 QR Code。</Text>
          </>
        ) : null}
        {notice ? <Notice tone={notice.tone} text={notice.text} testID="scan-notice" /> : null}

        {invoice ? (
          <>
            <Card testID="invoice-head">
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{invoice.number}</Text>
                <Text style={[t.type.sheetTitle, { color: t.c.ink }]}>{formatNtd(invoice.totalAmount)}</Text>
              </View>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{invoice.date}・賣方統編 {invoice.sellerId}・{invoice.lines.length}/{invoice.itemCount} 項</Text>
            </Card>
            {invoiceNeedsRight(invoice) ? (
              <View style={{ gap: t.space[2] }}>
                <Notice tone="info" text="品項還沒讀完，請掃描發票右側的 QR Code。" />
                <ScanCamera onScan={onScan} paused={false} height={180} />
              </View>
            ) : null}
            {invoice.namesUnreadable ? <Notice text="部分品名無法辨識，請手動配對或改為只記帳。" /> : null}
            <FormField label="商店" value={store} onChangeText={setStore} placeholder="例：全聯（下次同一賣方自動帶入）" testID="invoice-store" />
            {lines.map((l, i) => {
              const item = l.itemId ? items.find((x) => x.id === l.itemId) : undefined;
              return (
                <Card key={i} testID={`invoice-line-${i}`} style={{ padding: t.space[3] }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{l.name}</Text>
                    <Text style={[t.type.body, { color: t.c.ink2 }]}>{l.quantity} × {l.unitPrice}</Text>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => setPickFor(i)} testID={`invoice-match-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
                    {item ? <Badge label={l.auto ? '自動配對' : '入庫'} tone="ok" /> : <Badge label="只記帳・非計畫" tone="pending" />}
                    <Text style={[t.type.control, { color: item ? t.c.ink : t.c.muted, flex: 1 }]} numberOfLines={1}>
                      {item ? `${item.name}・每件 ${l.perUnit} ${l.unit}（共 ${l.quantity * l.perUnit} ${l.unit}）` : '點一下配對到物品'}
                    </Text>
                    <Text style={[t.type.control, { color: t.accent }]}>更改</Text>
                  </Pressable>
                  {item && !l.auto ? (
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: l.remember }} onPress={() => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, remember: !x.remember } : x)))} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name={l.remember ? 'checked' : 'unchecked'} size={18} color={l.remember ? t.accent : t.c.muted} /><Text style={[t.type.control, { color: l.remember ? t.accent : t.c.muted }]}>記住這個對應</Text></View>
                    </Pressable>
                  ) : null}
                </Card>
              );
            })}
            <PurchaseMetaEditor value={{ ...meta, date: invoice.date, store }} onChange={(v) => { setMeta(v); setStore(v.store); }} />
            <Button label={`確認・入庫 ${lines.filter((l) => l.itemId).length} 項＋記帳 ${formatNtd(invoice.totalAmount)}`} block onPress={saveInvoice} testID="invoice-save" />
            <Button label="取消" variant="secondary" size="md" block onPress={() => { setInvoice(null); setLines([]); }} />
          </>
        ) : null}
      </ScrollView>

      <BottomSheet visible={!!bound} onClose={() => setBound(null)} title={bound?.item.name ?? ''} testID="barcode-sheet" footer={<Button label={action === 'In' ? `入庫 ${qty} ${bound?.unit}` : action === 'Use' ? `用掉 ${qty} ${bound?.unit}` : `加入採購 ${qty} ${bound?.unit}`} block onPress={doBound} testID="barcode-confirm" />}>
        {bound ? (
          <>
            <Text style={[t.type.caption, { color: t.c.muted }]}>目前 {formatQuantity(bound.item.stock, bound.item.baseUnit, bound.item.conversions)}・條碼 {bound.code}</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2] }} accessibilityRole="radiogroup">
              {(['In', 'Use', 'Shop'] as Action[]).map((a) => <Chip key={a} role="radio" label={a === 'In' ? '入庫' : a === 'Use' ? '用掉' : '加採購'} selected={action === a} onPress={() => setAction(a)} testID={`barcode-action-${a}`} />)}
            </View>
            <Stepper value={qty} onChange={setQty} min={1} unit={bound.unit} testID="barcode-qty" />
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              {[bound.item.baseUnit, ...bound.item.conversions.map((c) => c.unitName)].map((u) => <Chip key={u} role="radio" label={u} selected={bound.unit === u} onPress={() => setBound({ ...bound, unit: u })} />)}
            </View>
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={!!fresh} onClose={() => setFresh(null)} title="新的條碼" testID="fresh-sheet">
        <Text style={[t.type.caption, { color: t.c.muted }]}>條碼 {fresh}。歸到現有物品（合併庫存），或建立新物品。</Text>
        <FormField label="" value={freshQuery} onChangeText={setFreshQuery} placeholder="搜尋物品，或輸入新物品名稱" testID="fresh-query" />
        {items.filter((i) => i.trackingType === 'Consumable' && (!freshQuery.trim() || i.name.includes(freshQuery.trim()))).slice(0, 8).map((i) => (
          <View key={i.id} style={{ gap: t.space[1], paddingVertical: t.space[1], borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>{i.name}</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              {[i.baseUnit, ...i.conversions.map((c) => c.unitName)].map((u) => <Chip key={u} label={`掃一次＝1 ${u}`} onPress={() => bindTo(i, u)} testID={`fresh-bind-${i.name}-${u}`} />)}
            </View>
          </View>
        ))}
        {freshQuery.trim() && !items.some((i) => i.name === freshQuery.trim()) ? (
          <View style={{ gap: t.space[2] }}>
            <FormField label="單位" value={freshUnit} onChangeText={setFreshUnit} maxLength={6} testID="fresh-unit" />
            <Button label={`建立「${freshQuery.trim()}」並綁定`} variant="outline" onPress={createAndBind} testID="fresh-create" />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={pickFor !== null} onClose={() => setPickFor(null)} title={`配對「${pickName}」`} testID="match-sheet">
        <Button label="只記帳（不入庫）" variant="secondary" size="md" onPress={() => { setLines((ls) => ls.map((x, j) => (j === pickFor ? { ...x, itemId: null, unit: '件', perUnit: 1, auto: false } : x))); setPickFor(null); }} />
        {items.filter((i) => i.trackingType === 'Consumable').map((i) => (
          <View key={i.id} style={{ gap: t.space[1], paddingVertical: t.space[1], borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>{i.name}</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              {[{ unit: i.baseUnit, per: 1 }, ...i.conversions.map((c) => ({ unit: i.baseUnit, per: c.factorToBase, label: `1 ${c.unitName}` }))].map((o) => (
                <Chip
                  key={`${o.per}`}
                  label={`每件＝${o.per} ${o.unit}`}
                  onPress={() => { setLines((ls) => ls.map((x, j) => (j === pickFor ? { ...x, itemId: i.id, unit: o.unit, perUnit: o.per, auto: false, remember: true } : x))); setPickFor(null); }}
                  testID={`match-${i.name}-${o.per}`}
                />
              ))}
            </View>
          </View>
        ))}
      </BottomSheet>
    </SafeAreaView>
  );
}
