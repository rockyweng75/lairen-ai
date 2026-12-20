import { compareOffers, offerPerItemBase, versusHistory, type Offer } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BackHeader, Badge, Button, Card, Chip, FormField, Notice, Screen, useToast } from '../../components';
import { itemViews, type ItemView } from '../../modules/inventory/data';
import { isModuleOn } from '../../data/modules';
import { mutations } from '../../data/mutations';
import { itemPurchaseHistory } from '../../modules/inventory/purchases';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

const LETTERS = 'ABCD';
const UNITS = ['ml', 'l', 'g', 'kg', '入', '抽', '捲'];
const empty = (): Draft => ({ price: '', size: '', unit: 'ml' });
interface Draft { price: string; size: string; unit: string }
const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const pct = (x: number) => `${x > 0 ? '貴' : '便宜'} ${Math.abs(Math.round(x * 100))}%`;

/** 賣場比價（#65 §4）：2～4 個選項換算每單位價格；選了物品就和購買紀錄比（上次、平均、最低） */
export default function ToolCompare() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const [drafts, setDrafts] = useState<Draft[]>([empty(), empty()]);
  const [q, setQ] = useState('');
  const [item, setItem] = useState<ItemView | null>(null);
  const invOn = isModuleOn(sync, 'inventory');
  const offers: Offer[] = drafts.map((d) => ({ price: Number(d.price) || 0, size: Number(d.size) || 0, unit: d.unit }));
  const touched = offers.filter((o) => o.price > 0 && o.size > 0).length;
  const res = useMemo(() => compareOffers(offers), [JSON.stringify(offers)]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => (invOn ? itemViews(sync).filter((i) => !i.asset) : []), [sync, invOn]);
  const matches = q.trim() && !item ? items.filter((i) => i.name.includes(q.trim())).slice(0, 6) : [];
  const history = useMemo(() => (item ? itemPurchaseHistory(sync, item.id) : null), [sync, item]);
  const best = res.best != null ? offers[res.best] : null;
  const bestBase = best && item ? offerPerItemBase(best, item) : null;
  const vs = bestBase != null && history ? versusHistory(bestBase, history.recent) : null;

  const set = (i: number, k: keyof Draft, v: string) => setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  const addShopping = () => {
    if (!best) return;
    const name = item?.name ?? `比價商品 ${best.size}${best.unit}`;
    const m = mutations.addShopping({ itemId: item?.id ?? null, name, quantity: 1, unit: item ? item.baseUnit : '個' });
    mutate(m);
    const id = m.ids?.id;
    toast.show({ message: `已加到採購清單：${name}`, onUndo: id ? async () => mutate(mutations.deleteShopping(id)) : undefined });
  };

  return (
    <Screen>
      <BackHeader title="賣場比價" />
      {drafts.map((d, i) => (
        <Card key={i} testID={`compare-${i}`} style={{ gap: t.space[2], borderColor: res.best === i ? t.c.inventory : t.c.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>選項 {LETTERS[i]}</Text>
            {res.best === i ? <View testID={`compare-best-${i}`}><Badge label="最划算" tone="ok" /></View> : null}
            {res.rows[i]?.perUnit != null ? <Text style={[t.type.body, { color: t.c.ink2 }]} testID={`compare-per-${i}`}>每 {res.rows[i].label} {money(res.rows[i].perUnit!)}</Text> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <View style={{ flex: 1 }}><FormField label="價格" value={d.price} onChangeText={(v) => set(i, 'price', v)} keyboardType="decimal-pad" placeholder="元" testID={`compare-price-${i}`} /></View>
            <View style={{ flex: 1 }}><FormField label="容量／數量" value={d.size} onChangeText={(v) => set(i, 'size', v)} keyboardType="decimal-pad" testID={`compare-size-${i}`} /></View>
            <View style={{ flex: 1 }}><FormField label="單位" value={d.unit} onChangeText={(v) => set(i, 'unit', v)} testID={`compare-unit-${i}`} /></View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1] }}>
            {UNITS.map((u) => <Chip key={u} role="radio" label={u} selected={d.unit === u} onPress={() => set(i, 'unit', u)} testID={`compare-unit-${i}-${u}`} />)}
          </View>
        </Card>
      ))}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        {drafts.length < 4 ? <Button label="加一個選項" icon="add" size="sm" variant="secondary" onPress={() => setDrafts((ds) => [...ds, empty()])} testID="compare-add" /> : null}
        {drafts.length > 2 ? <Button label="移除最後一個" size="sm" variant="secondary" onPress={() => setDrafts((ds) => ds.slice(0, -1))} testID="compare-remove" /> : null}
      </View>
      {touched >= 2 && res.error ? <Notice text={res.error} testID="compare-error" /> : null}
      {res.best != null && res.saving ? <Text style={[t.type.body, { color: t.c.ink }]} testID="compare-saving">選項 {LETTERS[res.best]} 每單位比第二名便宜 {Math.round(res.saving * 100)}%</Text> : null}

      {invOn ? (
        <Card style={{ gap: t.space[2] }} testID="compare-item">
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>和以前買的比</Text>
          {item ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{item.name}</Text>
              <Button label="換一個" size="sm" variant="secondary" onPress={() => { setItem(null); setQ(''); }} testID="compare-item-clear" />
            </View>
          ) : (
            <>
              <FormField label="對應的物品（選填）" value={q} onChangeText={setQ} placeholder="輸入品名" testID="compare-item-q" />
              {matches.map((m) => (
                <Pressable key={m.id} onPress={() => setItem(m)} accessibilityRole="button" style={{ paddingVertical: t.space[1] }} testID={`compare-item-${m.id}`}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>{m.name}</Text>
                </Pressable>
              ))}
            </>
          )}
          {item && history ? (
            !history.recent.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有這個物品有金額的購買紀錄</Text>
              : bestBase == null ? <Text style={[t.type.caption, { color: t.c.muted }]}>最划算的選項單位換不成「{item.baseUnit}」，無法和紀錄比較</Text>
                : vs ? (
                  <View style={{ gap: 2 }} testID="compare-history">
                    <Text style={[t.type.body, { color: t.c.ink }]}>最划算每 {item.baseUnit} {money(Math.round(bestBase * 10) / 10)}</Text>
                    <Text style={[t.type.caption, { color: t.c.ink2 }]}>上次 {money(vs.latest)}（{pct(vs.vsLatest)}）・平均 {money(Math.round(vs.average * 10) / 10)}（{pct(vs.vsAverage)}）・最低 {money(vs.min)}（{pct(vs.vsMin)}）</Text>
                    {history.stores[0] ? <Text style={[t.type.caption, { color: t.c.muted }]}>最低價在 {[...history.stores].sort((a, b) => a.min - b.min)[0].store}</Text> : null}
                  </View>
                ) : null
          ) : null}
        </Card>
      ) : null}
      {invOn && best ? <Button label={`把選項 ${LETTERS[res.best!]} 加採購`} icon="shopping" variant="outline" onPress={addShopping} testID="compare-shopping" /> : null}
    </Screen>
  );
}
