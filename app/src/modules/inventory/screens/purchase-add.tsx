import { formatNtd, formatQuantity, paymentName, toBase, UNPLANNED_REASONS } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, DateField, EmptyState, FormField, isIsoDate, Notice, Screen } from '../../../components';
import { PurchaseMetaEditor, usePurchaseMeta } from '../components/PurchaseMeta';
import { itemViews, type ItemView } from '../data';
import { shoppingViews } from '../../ledger/data';
import { setSharedIn, takeReceiptDraft } from '../../../data/handoff';
import { pickPhoto } from '../../../data/pickPhoto';
import { matchItem } from '../../../data/assistant';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { Icon } from '../../../components/Icon';

interface Line { key: number; itemId: string | null; name: string; qty: string; unit: string; amount: string; reason: string | null; expiry: string; shoppingId: string | null; sourceName?: string }

/** 補登購買：可混合清單內、清單外（必選非計畫原因）與只記帳品項；確認頁列出所有連動結果；可撤銷 */
export default function PurchaseAdd() {
  const t = useTheme();
  const router = useRouter();
  const { sync, mutate, me, sealPersonal } = useSession();
  const items = useMemo(() => itemViews(sync), [sync]);
  const pending = useMemo(() => shoppingViews(sync, () => ''), [sync]);
  // 從助手的收據辨識進來：預先填好商店、日期與品項（仍需逐項確認）
  const [draft] = useState(() => takeReceiptDraft());
  const { meta, setMeta, remember } = usePurchaseMeta(draft ? { date: draft.date ?? undefined, store: draft.store ?? undefined } : null);
  const [lines, setLines] = useState<Line[]>([]);
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [picker, setPicker] = useState(false);
  const [pq, setPq] = useState('');
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [seq, setSeq] = useState(1);
  const byId = new Map(items.map((i) => [i.id, i]));
  useEffect(() => {
    if (!draft?.items.length) return;
    const next: Line[] = draft.items.map((x, k) => {
      const i = matchItem(sync, x.name, 'Consumable');
      const planned = i ? pending.find((r) => r.itemId === i.id) : undefined;
      return { key: k + 1, itemId: i?.id ?? null, name: i?.name ?? x.name, qty: String(x.quantity ?? planned?.quantity ?? 1), unit: x.unit && i && (x.unit === i.baseUnit || i.conversions.some((c) => c.unitName === x.unit)) ? x.unit : i?.baseUnit ?? x.unit ?? '個', amount: x.amount != null ? String(x.amount) : '', reason: planned ? null : 'Impulse', expiry: '', shoppingId: planned?.id ?? null, sourceName: x.name };
    });
    setLines(next);
    setSeq(next.length + 1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key: number, p: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
    setErrors((e) => ({ ...e, [key]: '' }));
  };
  const addItem = (i: ItemView | null, name?: string) => {
    const planned = i ? pending.find((r) => r.itemId === i.id) : undefined;
    setLines((ls) => [...ls, { key: seq, itemId: i?.id ?? null, name: i?.name ?? name ?? '', qty: String(planned?.quantity ?? 1), unit: planned?.unit ?? i?.baseUnit ?? '個', amount: '', reason: planned ? null : 'Impulse', expiry: '', shoppingId: planned?.id ?? null }]);
    setSeq((n) => n + 1);
    setPicker(false);
    setPq('');
  };

  const validate = () => {
    const e: Record<number, string> = {};
    for (const l of lines) {
      if (!l.name.trim()) e[l.key] = '請輸入品項名稱';
      else if (!(Number(l.qty) > 0)) e[l.key] = '數量需大於 0';
      else if (l.amount && !(Number(l.amount) > 0)) e[l.key] = '金額需大於 0';
      else if (!l.shoppingId && !l.reason) e[l.key] = '清單外的品項請選擇原因';
      else if (l.expiry && !isIsoDate(l.expiry)) e[l.key] = '效期格式不正確';
    }
    setErrors(e);
    if (!lines.length) setFormError('請至少加入一個品項');
    else if (!isIsoDate(meta.date)) setFormError('購買日期格式不正確');
    else setFormError(null);
    return !Object.values(e).some(Boolean) && lines.length > 0 && isIsoDate(meta.date);
  };

  const total = lines.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const unplanned = lines.filter((l) => !l.shoppingId);

  const commit = () => {
    const m = mutations.purchase(sync, {
      date: meta.date, store: meta.store.trim(), paymentMethod: meta.paymentMethod, ownerUserId: meta.personal ? me?.id ?? null : null, total: null, seal: sealPersonal,
      lines: lines.map((l) => ({ itemId: l.itemId, freeText: l.itemId ? null : l.name.trim(), quantity: Number(l.qty), unit: l.unit, amount: l.amount ? Number(l.amount) : null, shoppingListItemId: l.shoppingId, unplannedReason: l.shoppingId ? null : l.reason, expiryDate: l.expiry || null, sourceName: l.sourceName ?? null })),
      source: draft ? 'Receipt' : 'Manual',
    });
    if (typeof m === 'string') return setFormError(m);
    mutate(m);
    remember(meta);
    // 直接開「這次採購」看入庫結果；返回時不回到這張表單
    router.replace(`/purchase/${m.purchaseId}?done=1`);
  };

  if (step === 'confirm') {
    return (
      <Screen footer={<><Button label="確認寫入" block onPress={commit} testID="add-commit" /><Button label="返回修改" variant="secondary" size="md" block onPress={() => setStep('form')} /></>}>
        <BackHeader title="確認補登" />
        <Text style={[t.type.body, { color: t.c.ink2 }]}>確認後會同時完成以下動作：</Text>
        {formError ? <Notice text={formError} /> : null}
        <Card testID="add-effects">
          {lines.map((l) => {
            const item = l.itemId ? byId.get(l.itemId) : undefined;
            const base = item?.trackingType === 'Consumable' ? toBase(Number(l.qty), item.baseUnit, item.conversions, l.unit) : null;
            return (
              <Text key={l.key} style={[t.type.body, { color: t.c.ink }]}>
                {item?.trackingType === 'Consumable' ? `・入庫「${l.name}」${l.qty} ${l.unit}${base != null && l.unit !== item.baseUnit ? `（${base} ${item.baseUnit}）` : ''}` : item ? `・新增設備「${l.name}」` : `・只記帳「${l.name}」`}
                {l.shoppingId ? '，劃掉採購清單' : ''}
              </Text>
            );
          })}
          <Text style={[t.type.body, { color: t.c.ink }]}>・家計簿支出 {total ? formatNtd(total) : '（金額待補）'}，{paymentName(meta.paymentMethod)}，{meta.personal ? '個人帳' : '家庭共用'}，{meta.date}</Text>
          {unplanned.length ? <Text style={[t.type.body, { color: t.c.ledgerStrong }]}>・非計畫購買 {unplanned.length} 項{unplanned.some((l) => l.amount) ? ` ${formatNtd(unplanned.reduce((n, l) => n + (Number(l.amount) || 0), 0))}` : ''}</Text> : null}
        </Card>
      </Screen>
    );
  }

  const results = pq.trim() ? items.filter((i) => i.name.includes(pq.trim())) : items;
  /** 收據照片（#79）：交給助手的分層辨識（手機文字辨識 → 線上模型），結果回到這裡逐項確認才寫入 */
  const readReceipt = async (source: 'camera' | 'library') => {
    const p = await pickPhoto(source);
    if (!p) return;
    // ＃107：setSharedIn 會開「來人」面板處理收據
    setSharedIn({ image: { uri: p.uri, mimeType: p.mimeType ?? 'image/jpeg' } });
  };
  return (
    <Screen footer={<Button label="下一步" block onPress={() => validate() && setStep('confirm')} testID="add-next" />}>
      <BackHeader title="補登購買" />
      {draft ? <Notice tone="info" text={`已從收據帶入${draft.items.length ? ` ${draft.items.length} 個品項` : '商店與日期'}${draft.total != null ? `，收據總額 ${formatNtd(draft.total)}` : ''}。請逐項確認金額與對應的物品。`} testID="receipt-notice" /> : null}
      {formError ? <Notice text={formError} /> : null}
      {!draft ? (
        <Card testID="receipt-read">
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>有收據嗎？</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>拍照或從相簿選收據，助手讀出商店、日期與品項後帶回這裡，逐項確認才會記錄。</Text>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <View style={{ flex: 1 }}><Button label="拍收據" icon="camera" size="sm" variant="outline" block onPress={() => void readReceipt('camera')} testID="receipt-camera" /></View>
            <View style={{ flex: 1 }}><Button label="從相簿選擇" icon="photo" size="sm" variant="outline" block onPress={() => void readReceipt('library')} testID="receipt-library" /></View>
          </View>
        </Card>
      ) : null}
      <PurchaseMetaEditor value={meta} onChange={setMeta} collapsible={false} />
      <Text style={[t.type.label, { color: t.c.ink2 }]}>品項・{lines.length}</Text>
      {!lines.length ? <EmptyState icon="receipt" text="尚未加入品項。可以加入要入庫的物品，或只記帳的東西（例：零食）。" /> : null}
      {lines.map((l) => {
        const item = l.itemId ? byId.get(l.itemId) : undefined;
        const units = item ? [item.baseUnit, ...item.conversions.map((c) => c.unitName)] : [];
        return (
          <Card key={l.key} testID={`line-${l.name}`} style={{ borderColor: errors[l.key] ? t.c.dangerBorder : l.shoppingId ? t.c.border : t.c.ledgerBorder }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{l.name || '只記帳品項'}</Text>
              <Badge label={item ? '入庫' : '只記帳'} tone={item ? 'ok' : 'neutral'} />
              {l.shoppingId ? <Badge label="清單內" tone="info" /> : <Badge label="非計畫" tone="pending" />}
              <Pressable accessibilityRole="button" accessibilityLabel={`移除 ${l.name}`} hitSlop={8} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                <Icon name="close" size={20} color={t.c.muted} />
              </Pressable>
            </View>
            {!item ? <FormField label="名稱" value={l.name} onChangeText={(v) => set(l.key, { name: v })} testID={`line-name-${l.key}`} /> : null}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <View style={{ flex: 1 }}>
                <FormField label="數量" value={l.qty} onChangeText={(v) => set(l.key, { qty: v.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" testID={`line-qty-${l.key}`} />
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="金額（選填）" value={l.amount} onChangeText={(v) => set(l.key, { amount: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder="NT$" testID={`line-amount-${l.key}`} />
              </View>
            </View>
            {units.length > 1 ? (
              <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
                {units.map((u) => <Chip key={u} role="radio" label={u} selected={l.unit === u} onPress={() => set(l.key, { unit: u })} />)}
              </View>
            ) : null}
            {item?.trackExpiry ? <DateField label="效期（可不填）" value={l.expiry} onChange={(v) => set(l.key, { expiry: v })} /> : null}
            {!l.shoppingId ? (
              <View style={{ gap: t.space[1] }}>
                <Text style={[t.type.label, { color: t.c.ledgerStrong }]}>非計畫購買・原因</Text>
                <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
                  {UNPLANNED_REASONS.map((r) => <Chip key={r.key} role="radio" label={r.name} selected={l.reason === r.key} onPress={() => set(l.key, { reason: r.key })} testID={`line-reason-${l.key}-${r.key}`} />)}
                </View>
              </View>
            ) : (
              <Text style={[t.type.caption, { color: t.c.muted }]}>清單上 {pending.find((p) => p.id === l.shoppingId)?.quantity} {pending.find((p) => p.id === l.shoppingId)?.unit}，完成後劃掉</Text>
            )}
            {errors[l.key] ? <Text accessibilityRole="alert" style={[t.type.caption, { color: t.c.danger }]}>{errors[l.key]}</Text> : null}
          </Card>
        );
      })}
      <Button icon="add" label="加入品項" variant="outline" onPress={() => setPicker(true)} testID="add-line" />
      {total ? <Text style={[t.type.bodyStrong, { color: t.c.ink, textAlign: 'right' }]}>合計 {formatNtd(total)}</Text> : null}

      <BottomSheet visible={picker} onClose={() => setPicker(false)} title="加入品項" testID="line-picker">
        <FormField label="" value={pq} onChangeText={setPq} placeholder="搜尋物品，或輸入只記帳的名稱" testID="picker-search" />
        {pq.trim() ? <Button label={`只記帳：${pq.trim()}`} variant="secondary" size="md" onPress={() => addItem(null, pq.trim())} testID="picker-ledger-only" /> : null}
        {results.slice(0, 20).map((i) => (
          <Pressable key={i.id} accessibilityRole="button" onPress={() => addItem(i)} testID={`picker-${i.name}`} style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.row, borderBottomWidth: 1, borderBottomColor: t.c.divider, gap: t.space[2] }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>{i.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{i.trackingType === 'Asset' ? '設備' : `目前 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}`}</Text>
            </View>
            {pending.some((p) => p.itemId === i.id) ? <Badge label="清單上" tone="info" /> : null}
          </Pressable>
        ))}
      </BottomSheet>
    </Screen>
  );
}
