import {
  classifyScan, coreName, foldText, formatNtd, formatQuantity, guessNewItem, invoiceNeedsRight, ITEM_TEMPLATES, mergeInvoiceRight, nameSimilarity, parseInvoiceLeft, parsePack, perUnitFor, rankItems, toBase,
  type InvoiceParsed, type MatchableItem,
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
import { setSharedIn, takeScanCodes } from '../data/handoff';
import { readInvoiceFromImage } from '../data/invoiceFromImage';
import { pickPhoto } from '../data/pickPhoto';
import {
  addAllNew, applyAllSuggestions, applySuggestion, asLedgerOnly, asNewItem, draftLine, lineStatus, matchableItems, matchSummary, recentItemIds, restLedgerOnly, spaceLocationId, type InvoiceLineDraft,
} from '../data/invoiceMatch';
import { findBarcode, findInvoice } from '../data/scan';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { useTheme } from '../theme';
import { Icon } from '../components/Icon';

type Action = 'In' | 'Use' | 'Shop';
type Line = InvoiceLineDraft;
const TEMPLATE_BY_KEY = new Map(ITEM_TEMPLATES.map((x) => [x.key, x]));

/** 配對面板搜尋：名稱、別名、範本關鍵字或名稱相近 */
function itemMatchesQuery(i: MatchableItem, q: string): boolean {
  const f = foldText(q);
  if (!f) return true;
  if (foldText(i.name).includes(f) || (i.aliases ?? []).some((a) => foldText(a).includes(f))) return true;
  const tpl = i.templateKey ? TEMPLATE_BY_KEY.get(i.templateKey) : undefined;
  if (tpl?.keywords.some((k) => foldText(k).includes(f) || (f.length >= 2 && f.includes(foldText(k)) && foldText(k).length >= 2))) return true;
  return nameSimilarity(q, i.name) >= 0.34;
}

/** 掃描：商品條碼（已綁定一次完成入庫／用掉／加採購，可連續掃描；新條碼歸檔）與電子發票（配對、去重、一次入庫＋記帳） */
export default function Scan() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, mutate, me, sealPersonal } = useSession();
  const items = useMemo(() => itemViews(sync), [sync]);
  const matchItems = useMemo(() => matchableItems(sync), [sync]);
  const recent = useMemo(() => recentItemIds(sync), [sync]);
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const memberName = (id: string | null) => (id ? members.get(id) ?? '家人' : '家人');
  const [notice, setNotice] = useState<{ text: string; tone: 'danger' | 'info' } | null>(null);
  // 從相簿選的圖讀不到發票 QR：保留照片，讓使用者改用收據辨識（#79）
  const [noQrPhoto, setNoQrPhoto] = useState<{ uri: string; mimeType: string } | null>(null);
  const [reading, setReading] = useState(false);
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
  const [pickQuery, setPickQuery] = useState('');
  const [pickPrefill, setPickPrefill] = useState('');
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
    setLines(inv.lines.map((l) => draftLine(sync, inv.sellerId, l, matchItems)));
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
      setLines((ls) => [...ls, ...merged.lines.slice(ls.length).map((l) => draftLine(sync, merged.sellerId, l, matchItems))]);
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

  /** 從相簿選圖讀電子發票 QR（#79）：讀到就走同一個發票確認；讀不到提示改用收據辨識 */
  const fromLibrary = async () => {
    setNotice(null);
    setNoQrPhoto(null);
    const p = await pickPhoto('library');
    if (!p) return;
    setReading(true);
    try {
      const r = await readInvoiceFromImage(p.uri);
      if (r.kind === 'invoice') return void (await openInvoice(r.left, r.rights));
      if (r.kind === 'barcode') return void (await onScan(r.code));
      setNoQrPhoto({ uri: p.uri, mimeType: p.mimeType ?? 'image/jpeg' });
      setNotice({ text: r.rightOnly ? '只讀到發票右側的 QR Code，請選有左側 QR Code 的照片，或改用收據辨識。' : '這張照片讀不到電子發票的 QR Code。可以改用收據辨識，讀出的品項會讓你確認後才記錄。', tone: 'info' });
    } finally {
      setReading(false);
    }
  };
  const toReceipt = () => {
    if (!noQrPhoto) return;
    // ＃107：setSharedIn 會開「來人」面板處理收據
    setSharedIn({ image: noQrPhoto });
    setNoQrPhoto(null);
    setNotice(null);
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
      lines: lines.map((l) => ({
        ...l,
        shoppingListItemId: l.itemId ? pending.find((p) => p.itemId === l.itemId)?.id ?? null : null,
        newItem: l.newItem ? { ...l.newItem, defaultLocationId: spaceLocationId(sync, l.newItem.defaultSpace) } : null,
      })),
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
    if (i !== null) {
      const l = lines[i];
      const prefill = l?.suggestion?.keyword ?? coreName(l?.name ?? '');
      setPickName(l?.name ?? '');
      setPickQuery(prefill);
      setPickPrefill(prefill);
    }
    setPickForRaw(i);
  };
  const setLine = (i: number, f: (l: Line) => Line) => setLines((ls) => ls.map((x, j) => (j === i ? f(x) : x)));
  const summary = matchSummary(lines);

  // 配對面板：建議 → 最近買過 → 其他；搜尋框預填品名關鍵字
  const pick = useMemo(() => {
    if (pickFor === null) return null;
    const q = pickQuery.trim();
    const filtered = matchItems.filter((i) => itemMatchesQuery(i, q));
    const ranked = rankItems(pickName, q === pickPrefill.trim() ? matchItems : filtered).filter((r) => r.score >= 0.34).slice(0, 5);
    const sugIds = new Set(ranked.map((r) => r.item.id));
    const byId = new Map(filtered.map((i) => [i.id, i]));
    const recentList = recent.filter((id) => byId.has(id) && !sugIds.has(id)).map((id) => byId.get(id)!);
    const recentIds = new Set(recentList.map((i) => i.id));
    const others = filtered.filter((i) => !sugIds.has(i.id) && !recentIds.has(i.id)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, q ? 30 : 12);
    const guess = guessNewItem(pickName, undefined, q || undefined);
    return { ranked, recentList, others, guess, pack: parsePack(pickName) };
  }, [pickFor, pickQuery, pickPrefill, pickName, matchItems, recent]);
  const chooseItem = (i: MatchableItem, unit: string, per: number) => { if (pickFor === null) return; setLine(pickFor, (x) => ({ ...x, itemId: i.id, newItem: null, unit, perUnit: per, auto: false, remember: true, ledgerOnly: false })); setPickFor(null); };
  const optionRow = (i: MatchableItem, why: string | null, highlight: boolean) => {
    const per = perUnitFor(pick?.pack ?? null, i);
    const opts = [{ per, label: `每件 ${per} ${i.baseUnit}` }, ...(i.conversions ?? []).filter((c) => c.factorToBase !== per).map((c) => ({ per: c.factorToBase, label: `1 ${c.unitName}＝${c.factorToBase} ${i.baseUnit}` }))];
    return (
      <View key={i.id} style={{ gap: t.space[1], paddingVertical: t.space[2], borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
        <Text style={[t.type.body, { color: t.c.ink }]}>{i.name}</Text>
        {why ? <Text style={[t.type.caption, { color: t.c.muted }]}>{why}</Text> : null}
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
          {opts.map((o, k) => <Chip key={`${o.per}`} label={o.label} selected={highlight && k === 0} onPress={() => chooseItem(i, i.baseUnit, o.per)} testID={`match-${i.name}-${o.per}`} />)}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4], paddingBottom: 40 }}>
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
            <Button label="從相簿選擇" icon="photo" variant="outline" size="md" block loading={reading} onPress={() => void fromLibrary()} testID="scan-library" />
            <Text style={[t.type.caption, { color: t.c.muted }]}>已經拍好的電子發票照片，可以直接從相簿讀 QR Code。</Text>
          </>
        ) : null}
        {notice ? <Notice tone={notice.tone} text={notice.text} testID="scan-notice" /> : null}
        {noQrPhoto && !invoice ? <Button label="改用收據辨識" icon="receipt" variant="outline" size="md" block onPress={toReceipt} testID="scan-library-receipt" /> : null}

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
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }} testID="invoice-summary">
              <Badge label={`已配對 ${summary.matched}`} tone="ok" />
              <Badge label={`有建議 ${summary.suggested}`} tone="info" />
              <Badge label={`新品項 ${summary.new}`} tone="pending" />
              {summary.ledger ? <Badge label={`只記帳 ${summary.ledger}`} /> : null}
            </View>
            {summary.suggested || summary.new ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }}>
                <Button label={`全部套用建議（${summary.suggested}）`} size="sm" disabled={!summary.suggested} onPress={() => setLines(applyAllSuggestions)} testID="invoice-apply-all" />
                <Button label="新品項都新增成物品" size="sm" variant="outline" disabled={!summary.new} onPress={() => setLines(addAllNew)} testID="invoice-new-all" />
                <Button label="其餘只記帳" size="sm" variant="outline" onPress={() => setLines(restLedgerOnly)} testID="invoice-rest-ledger" />
              </ScrollView>
            ) : null}
            {lines.map((l, i) => {
              const item = l.itemId ? items.find((x) => x.id === l.itemId) : undefined;
              const st = lineStatus(l);
              const sug = l.suggestion;
              return (
                <Card key={i} testID={`invoice-line-${i}`} style={{ padding: t.space[3] }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{l.name}</Text>
                    <Text style={[t.type.body, { color: t.c.ink2 }]}>{l.quantity} × {l.unitPrice}</Text>
                  </View>
                  {st === 'matched' || st === 'ledger' ? (
                    <Pressable accessibilityRole="button" onPress={() => setPickFor(i)} testID={`invoice-match-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
                      {l.newItem ? <Badge label="新增物品" tone="ok" /> : item ? <Badge label={l.auto ? '自動配對' : '已配對'} tone="ok" /> : <Badge label="只記帳" />}
                      <Text style={[t.type.control, { color: st === 'matched' ? t.c.ink : t.c.muted, flex: 1 }]} numberOfLines={2}>
                        {l.newItem
                          ? `新增「${l.newItem.name}」・每件 ${l.perUnit} ${l.unit}`
                          : item ? `${item.name}・每件 ${l.perUnit} ${l.unit}（共 ${l.quantity * l.perUnit} ${l.unit}）${l.auto ? '・上次記住的' : ''}` : '不入庫，只記在家計簿'}
                      </Text>
                      <Text style={[t.type.control, { color: t.accent }]}>更改</Text>
                    </Pressable>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap', minHeight: t.size.touch }}>
                      {st === 'suggested' && sug ? (
                        <>
                          <Badge label="建議" tone="info" />
                          <Chip label={`${sug.name}・每件 ${sug.perUnit} ${sug.unit}`} onPress={() => setLine(i, applySuggestion)} testID={`invoice-apply-${i}`} />
                        </>
                      ) : (
                        <>
                          <Badge label="家裡還沒有" tone="pending" />
                          <Chip label={`＋ 新增「${guessNewItem(l.name).name}」`} onPress={() => setLine(i, (x) => asNewItem(x))} testID={`invoice-new-${i}`} />
                          <Chip label="只記帳" onPress={() => setLine(i, asLedgerOnly)} testID={`invoice-ledger-${i}`} />
                        </>
                      )}
                      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setPickFor(i)} testID={`invoice-match-${i}`}>
                        <Text style={[t.type.control, { color: t.accent }]}>其他</Text>
                      </Pressable>
                    </View>
                  )}
                  {st === 'matched' && !l.auto ? (
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: l.remember }} onPress={() => setLine(i, (x) => ({ ...x, remember: !x.remember }))} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name={l.remember ? 'checked' : 'unchecked'} size={18} color={l.remember ? t.accent : t.c.muted} /><Text style={[t.type.control, { color: l.remember ? t.accent : t.c.muted }]}>記住這個對應</Text></View>
                    </Pressable>
                  ) : null}
                </Card>
              );
            })}
            <PurchaseMetaEditor value={{ ...meta, date: invoice.date, store }} onChange={(v) => { setMeta(v); setStore(v.store); }} />
            <Button label={`確認・入庫 ${summary.matched} 項＋記帳 ${formatNtd(invoice.totalAmount)}`} block onPress={saveInvoice} testID="invoice-save" />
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
        <FormField label="搜尋物品" value={pickQuery} onChangeText={setPickQuery} placeholder="輸入物品名稱" maxLength={30} testID="match-search" />
        {pick?.ranked.length ? <Text style={[t.type.label, { color: t.c.muted }]}>建議</Text> : null}
        {pick?.ranked.map((r, k) => optionRow(r.item, r.score >= 0.9 ? '名稱相同' : r.keyword && r.keyword !== r.item.name ? `品名有「${r.keyword}」` : '名稱相近', k === 0))}
        {pick?.recentList.length ? <Text style={[t.type.label, { color: t.c.muted }]}>最近買過</Text> : null}
        {pick?.recentList.map((i) => optionRow(i, null, false))}
        {pick?.others.length ? <Text style={[t.type.label, { color: t.c.muted }]}>其他</Text> : null}
        {pick?.others.map((i) => optionRow(i, null, false))}
        {pick && !pick.ranked.length && !pick.recentList.length && !pick.others.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>家裡沒有符合「{pickQuery.trim()}」的物品</Text> : null}
        {pick ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => { if (pickFor === null) return; setLine(pickFor, (x) => asNewItem(x, pickQuery.trim() || undefined)); setPickFor(null); }}
            testID="match-new"
            style={{ gap: 2, padding: t.space[3], borderRadius: t.radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent }}
          >
            <Text style={[t.type.bodyStrong, { color: t.accent }]}>＋ 新增物品「{pick.guess.name}」</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>
              單位「{pick.guess.baseUnit}」{pick.guess.defaultSpace ? `、放「${pick.guess.defaultSpace}」` : ''}{pick.guess.trackExpiry ? '、追蹤效期' : ''}（從品名與範本推測，之後可在物品頁修改）
            </Text>
          </Pressable>
        ) : null}
        <Button label="只記帳（不入庫）" variant="secondary" size="md" onPress={() => { if (pickFor !== null) setLine(pickFor, asLedgerOnly); setPickFor(null); }} testID="match-ledger" />
      </BottomSheet>
    </SafeAreaView>
  );
}
