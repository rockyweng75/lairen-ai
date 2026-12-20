import {
  ANNIVERSARY_KIND_LABEL, ANNIVERSARY_KINDS, anniversaryDateLabel, daysLeftLabel, DEFAULT_REMIND_DAYS, nthLabel, REMIND_DAY_CHOICES, solarToLunar,
  type AnniversaryKind, type AnniversaryLike,
} from '@home/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet, Button, Chip, EmptyState, Fab, fabClearance, FormField, SwipeGroup, SwipeRow, useToast, Toggle } from '../../../../components';
import type { SwipeAction } from '../../../../components/SwipeRow';
import { anniversaryViews, SHOPPING_IDEAS } from '../../anniversaries';
import { memberNames } from '../../meals';
import { isModuleOn } from '../../../../data/modules';
import { mutations } from '../../../../data/mutations';
import { useSession } from '../../../../data/session';
import { useToday } from '../../../../data/today';
import { useModuleVisible } from '../../../../features/ModuleLock';
import { ThemeProvider, useTheme } from '../../../../theme';

interface Form { id: string | null; name: string; kind: AnniversaryKind; lunar: boolean; leap: boolean; month: string; day: string; year: string; memberId: string | null; remindDays: number[]; giftBudget: string; note: string }
const blank = (): Form => ({ id: null, name: '', kind: 'Birthday', lunar: false, leap: false, month: '', day: '', year: '', memberId: null, remindDays: [...DEFAULT_REMIND_DAYS], giftBudget: '', note: '' });
const toForm = (a: AnniversaryLike): Form => ({ id: a.id, name: a.name, kind: a.kind, lunar: a.lunar, leap: !!a.leap, month: String(a.month), day: String(a.day), year: a.year ? String(a.year) : '', memberId: a.memberId ?? null, remindDays: a.remindDays, giftBudget: a.giftBudget ? String(a.giftBudget) : '', note: a.note ?? '' });
const REMIND_LABEL = (d: number) => (d === 0 ? '當天' : `前 ${d} 天`);

/** 紀念日（#80 ③）：依下一次日期排序、還有幾天與幾歲／第幾年；加採購、記帳都要在面板確認後才寫入 */
export default function AnniversariesScreen() {
  return (
    <ThemeProvider module="plans">
      <Anniversaries />
    </ThemeProvider>
  );
}

function Anniversaries() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const today = useToday();
  const visible = useModuleVisible();
  const list = useMemo(() => anniversaryViews(sync, today), [sync, today]);
  const names = useMemo(() => memberNames(sync), [sync]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string>();
  const [shop, setShop] = useState<{ a: AnniversaryLike; picked: string[]; extra: string } | null>(null);
  const [entry, setEntry] = useState<{ a: AnniversaryLike; amount: string; note: string; error?: string } | null>(null);
  const shoppingOn = isModuleOn(sync, 'inventory') && visible('inventory');
  const ledgerOn = isModuleOn(sync, 'ledger') && visible('ledger');
  const params = useLocalSearchParams<{ open?: string }>();
  useEffect(() => {
    const a = params.open ? list.find((x) => x.id === params.open) : null;
    if (a) { setError(undefined); setForm(toForm(a)); }
  }, [params.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!form) return;
    const num = (v: string) => (v.trim() ? Number(v.trim()) : null);
    const m = mutations.saveAnniversary(form.id ? { id: form.id } : null, {
      name: form.name, kind: form.kind, lunar: form.lunar, leap: form.leap, month: Number(form.month), day: Number(form.day), year: num(form.year), memberId: form.memberId, remindDays: form.remindDays, giftBudget: num(form.giftBudget), note: form.note,
    }, form.lunar ? solarToLunar(today)?.year ?? Number(today.slice(0, 4)) : Number(today.slice(0, 4)));
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: form.id ? `已更新「${form.name.trim()}」` : `已新增「${form.name.trim()}」`, onUndo: form.id ? undefined : async () => mutate(mutations.deleteAnniversary(m.ids!.id)) });
    setForm(null);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><BackHeader title="紀念日" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: fabClearance(t), gap: t.space[3] }} testID="anniversaries">
        {!list.length ? <EmptyState icon="anniversary" text="還沒有紀念日。例：奶奶生日（農曆）、結婚紀念日。按右下 ＋ 新增。" /> : null}
        <SwipeGroup>
          {list.map((a) => {
            const nth = a.next ? nthLabel(a.kind, a.next.nth) : null;
            const sub = [ANNIVERSARY_KIND_LABEL[a.kind], anniversaryDateLabel(a), nth, a.memberId ? names.get(a.memberId) : null, a.giftBudget ? `禮物預算 NT$ ${a.giftBudget.toLocaleString('en-US')}` : null].filter(Boolean).join('・');
            const actions: SwipeAction[] = [];
            if (shoppingOn) actions.push({ label: '加採購', icon: 'shopping', onPress: () => setShop({ a, picked: SHOPPING_IDEAS[a.kind].slice(0, 2), extra: '' }) });
            if (ledgerOn) actions.push({ label: '記帳', icon: 'wallet', onPress: () => setEntry({ a, amount: a.giftBudget ? String(a.giftBudget) : '', note: `${a.name}禮物` }) });
            actions.push({ label: '刪除', icon: 'delete', onPress: () => { mutate(mutations.deleteAnniversary(a.id)); toast.show({ message: `已刪除「${a.name}」`, onUndo: async () => mutate(mutations.restoreAnniversary(a.id)) }); } });
            return (
              <SwipeRow key={a.id} id={a.id} testID={`anniv-${a.name}`} onPress={() => { setError(undefined); setForm(toForm(a)); }} actions={actions as [SwipeAction]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                  <View style={{ width: 52, alignItems: 'center', borderRadius: t.radius.md, backgroundColor: t.c.plansTint, paddingVertical: t.space[1] }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.plansStrong }]}>{a.next ? `${Number(a.next.date.slice(5, 7))}/${Number(a.next.date.slice(8))}` : '—'}</Text>
                    <Text style={[t.type.micro, { color: t.c.plansStrong }]} testID={`anniv-days-${a.name}`}>{a.next ? daysLeftLabel(a.next.daysLeft) : ''}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{a.name}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]} testID={`anniv-sub-${a.name}`}>{sub}</Text>
                  </View>
                </View>
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        <Text style={[t.type.micro, { color: t.c.muted }]}>每年重複，也會標在家庭計劃月曆上。農曆遇到沒有閏月的年份用一般月份。</Text>
      </ScrollView>
      <Fab label="新增紀念日" onPress={() => { setError(undefined); setForm(blank()); }} testID="anniv-add" />

      <BottomSheet visible={!!form} onClose={() => setForm(null)} title={form?.id ? '編輯紀念日' : '新增紀念日'} testID="anniv-sheet" footer={<Button label="儲存" onPress={save} block testID="anniv-save" />}>
        {form ? (
          <View style={{ gap: t.space[3] }}>
            <FormField label="名稱" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="例：奶奶生日" testID="anniv-name" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {ANNIVERSARY_KINDS.map((k) => <Chip key={k} role="radio" label={ANNIVERSARY_KIND_LABEL[k]} selected={form.kind === k} onPress={() => setForm({ ...form, kind: k })} testID={`anniv-kind-${k}`} />)}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>農曆</Text>
              <Toggle value={form.lunar} onValueChange={(v) => setForm({ ...form, lunar: v, leap: v ? form.leap : false })} accessibilityLabel="農曆" testID="anniv-lunar" />
            </View>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <View style={{ flex: 1 }}><FormField label={form.lunar ? '農曆月' : '月'} value={form.month} onChangeText={(v) => setForm({ ...form, month: v })} keyboardType="number-pad" placeholder="10" testID="anniv-month" /></View>
              <View style={{ flex: 1 }}><FormField label={form.lunar ? '農曆日' : '日'} value={form.day} onChangeText={(v) => setForm({ ...form, day: v })} keyboardType="number-pad" placeholder="22" testID="anniv-day" /></View>
              <View style={{ flex: 1.3 }}><FormField label="年份（選填）" value={form.year} onChangeText={(v) => setForm({ ...form, year: v })} keyboardType="number-pad" placeholder="1946" testID="anniv-year" /></View>
            </View>
            {form.lunar ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>閏月</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>沒有閏月的年份用一般月份</Text>
                </View>
                <Toggle value={form.leap} onValueChange={(v) => setForm({ ...form, leap: v })} accessibilityLabel="閏月" testID="anniv-leap" />
              </View>
            ) : null}
            <Text style={[t.type.label, { color: t.c.ink2 }]}>是誰的（選填）</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              <Chip role="radio" label="不指定" selected={!form.memberId} onPress={() => setForm({ ...form, memberId: null })} testID="anniv-member-none" />
              {[...names].map(([id, n]) => <Chip key={id} role="radio" label={n} selected={form.memberId === id} onPress={() => setForm({ ...form, memberId: id })} testID={`anniv-member-${n}`} />)}
            </View>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>提醒</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {REMIND_DAY_CHOICES.map((d) => <Chip key={d} label={REMIND_LABEL(d)} selected={form.remindDays.includes(d)} onPress={() => setForm({ ...form, remindDays: form.remindDays.includes(d) ? form.remindDays.filter((x) => x !== d) : [...form.remindDays, d] })} testID={`anniv-remind-${d}`} />)}
            </View>
            <FormField label="禮物預算（選填）" value={form.giftBudget} onChangeText={(v) => setForm({ ...form, giftBudget: v })} keyboardType="number-pad" placeholder="3000" testID="anniv-budget" />
            <FormField label="備註（選填）" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} testID="anniv-note" />
            {error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="anniv-error">{error}</Text> : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={!!shop} onClose={() => setShop(null)} title={`為「${shop?.a.name ?? ''}」加採購`} testID="anniv-shop-sheet" footer={<Button label="加入採購清單" onPress={() => {
        if (!shop) return;
        const m = mutations.anniversaryShopping(sync, shop.a, [...shop.picked, ...shop.extra.split(/[、,，\s]+/)].filter(Boolean));
        if (typeof m === 'string') return toast.show({ message: m });
        mutate(m);
        toast.show({ message: `已加入採購清單 ${m.ops.length} 項`, onUndo: async () => mutate(m.undo) });
        setShop(null);
      }} block testID="anniv-shop-save" />}>
        {shop ? (
          <View style={{ gap: t.space[3] }}>
            <Text style={[t.type.caption, { color: t.c.muted }]}>勾選要買的，確認後才加入；已在清單上的會略過。</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {SHOPPING_IDEAS[shop.a.kind].map((n) => <Chip key={n} label={n} selected={shop.picked.includes(n)} onPress={() => setShop({ ...shop, picked: shop.picked.includes(n) ? shop.picked.filter((x) => x !== n) : [...shop.picked, n] })} testID={`anniv-shop-${n}`} />)}
            </View>
            <FormField label="其他（用頓號分隔）" value={shop.extra} onChangeText={(v) => setShop({ ...shop, extra: v })} placeholder="氣球、拉炮" testID="anniv-shop-extra" />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={!!entry} onClose={() => setEntry(null)} title="記一筆禮物支出" testID="anniv-entry-sheet" footer={<Button label="記帳" onPress={() => {
        if (!entry) return;
        const m = mutations.anniversaryEntry(entry.a, { amount: Number(entry.amount), date: today, note: entry.note, paymentMethod: 'Cash' });
        if (typeof m === 'string' || !(Number(entry.amount) > 0)) return setEntry({ ...entry, error: typeof m === 'string' ? m : '金額需大於 0' });
        mutate(m);
        toast.show({ message: `已記帳「${entry.note.trim() || `${entry.a.name}禮物`}」NT$ ${Number(entry.amount).toLocaleString('en-US')}`, onUndo: async () => mutate(mutations.deleteEntry(m.ids!.id)) });
        setEntry(null);
      }} block testID="anniv-entry-save" />}>
        {entry ? (
          <View style={{ gap: t.space[3] }}>
            <FormField label="金額" value={entry.amount} onChangeText={(v) => setEntry({ ...entry, amount: v, error: undefined })} keyboardType="number-pad" error={entry.error} testID="anniv-entry-amount" />
            <FormField label="說明" value={entry.note} onChangeText={(v) => setEntry({ ...entry, note: v })} testID="anniv-entry-note" />
            <Text style={[t.type.caption, { color: t.c.muted }]}>記在共用帳「其他」・今天・現金；要改分類或付款方式可到家計簿編輯。</Text>
          </View>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}
