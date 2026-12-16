import { budgetState, formatNtd, monthBillSummary, LEDGER_CATEGORIES, ledgerCategory, PAYMENT_METHODS, paymentName, type EntryType } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, Button, Chip, DateField, EmptyState, Fab, fabClearance, FormField, isIsoDate, ModuleHeader, Paper, PaperText, SegmentedControl, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { budgetsFor, entryViews, monthSummary, type EntryFields, type EntryView } from '../../../data/ledger';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { LEDGER_ICON, PAY_ICON } from '../../../features/icons';
import { Icon, IconTile } from '../../../components/Icon';
import { useFollowToday, useToday } from '../../../data/today';
import { SensitiveGate, useSensitiveScreen } from '../../../features/AppLock';
import { QuickEntrySheet } from '../../../features/QuickEntrySheet';
import { useBills } from '../../../features/BillSheets';
import { billMonth } from '../../../data/bills';

const shiftMonth = (m: string, d: number) => {
  const [y, mo] = m.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1 + d, 1));
  return dt.toISOString().slice(0, 7);
};
const monthLabel = (m: string) => `${m.slice(0, 4)} 年 ${Number(m.slice(5))} 月`;

/** 家計簿總覽：共用／個人分開（個人帳只有本人看得到）；待補金額不計入合計；來自採購的帳目刪除不影響庫存 */
export default function LedgerOverview() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const params = useLocalSearchParams<{ edit?: string; action?: string }>();
  const { sync, mutate, me, openPersonal, sealPersonal } = useSession();
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  // 換日到下個月時，原本看本月的跟著換到新的本月
  useFollowToday(today, month, setMonth);
  const [scope, setScope] = useState<'shared' | 'personal'>('shared');
  // #57：個人帳是敏感畫面（禁止截圖；App 鎖「只在敏感畫面」時先解鎖）
  const sensitive = useSensitiveScreen(scope === 'personal');
  const all = useMemo(() => entryViews(sync, me?.id ?? null, openPersonal), [sync, me, openPersonal]);
  const entries = all.filter((e) => (scope === 'personal' ? !!e.ownerUserId : !e.ownerUserId));
  const summary = monthSummary(entries, month);
  const list = entries.filter((e) => e.date.startsWith(month));
  const [form, setForm] = useState<{ editing: EntryView | null; type: EntryType; amount: string; category: string; date: string; pay: string; note: string; personal: boolean } | null>(null);
  const [formError, setFormError] = useState<string>();
  // #81 固定支出：本月合計與待繳數（共用／個人分開）
  const billData = useBills(today);
  const billSum = monthBillSummary(billMonth(billData.bills.filter((b) => (scope === 'personal' ? !!b.ownerUserId : !b.ownerUserId)), billData.payments, month, today, billData.cal));

  // 新增走快速記帳（#62，與今天頁「記帳」共用）；編輯仍用完整表單
  const [quick, setQuick] = useState(false);
  const openNew = () => setQuick(true);
  // ＃107 快速指令「記一筆」：?action=add 直接開快速記帳（共用帳）
  useEffect(() => { if (params.action === 'add') setQuick(true); }, [params.action]);
  const openEdit = (e: EntryView) => {
    setFormError(undefined);
    setForm({ editing: e, type: e.type, amount: e.amount != null ? String(e.amount) : '', category: e.category, date: e.date, pay: e.paymentMethod, note: e.note, personal: !!e.ownerUserId });
  };
  // 從「這次採購」的「修改金額或分類」進來：直接開那筆帳目
  useEffect(() => {
    const e = params.edit ? all.find((x) => x.id === params.edit) : undefined;
    if (!e) return;
    setScope(e.ownerUserId ? 'personal' : 'shared');
    setMonth(e.date.slice(0, 7));
    openEdit(e);
  }, [params.edit]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 採購產生的帳目：點進去看這次買了什麼、入庫結果 */
  const openRow = (e: EntryView) => (e.source === 'Purchase' && e.sourceRefId ? router.push(`/purchase/${e.sourceRefId}`) : openEdit(e));
  const save = () => {
    if (!form) return;
    const amount = form.amount ? Number(form.amount) : null;
    if (!form.editing && !(amount! > 0)) return setFormError('請輸入金額');
    if (amount != null && !(amount > 0)) return setFormError('金額需大於 0');
    if (!isIsoDate(form.date)) return setFormError('日期格式不正確');
    const fields: EntryFields = { type: form.type, amount, date: form.date, category: form.category, paymentMethod: form.pay, note: form.note.trim(), source: form.editing?.source ?? 'Manual', sourceRefId: form.editing?.sourceRefId ?? null };
    const owner = form.personal ? me?.id ?? null : null;
    const m = form.editing ? mutations.updateEntry(form.editing, fields, owner, sealPersonal) : mutations.addEntry(fields, owner, sealPersonal);
    if (typeof m === 'string') return setFormError(m);
    mutate(m);
    toast.show({ message: form.editing ? '已更新帳目' : `已記一筆 ${ledgerCategory(form.category, form.type).name} ${formatNtd(amount ?? 0)}` });
    setForm(null);
  };
  const remove = (e: EntryView) => {
    mutate(mutations.deleteEntry(e.id));
    toast.show({ message: e.source === 'Purchase' ? '已刪除帳目（入庫紀錄不受影響）' : '已刪除帳目', onUndo: async () => mutate(mutations.restoreEntry(e.id)) });
  };
  const budgets = scope === 'shared' ? budgetsFor(sync, month) : {};
  const maxCat = Math.max(1, ...summary.byCategory.map((c) => c.amount));
  // 有預算但還沒花的分類也列出
  const catRows = [...summary.byCategory, ...Object.keys(budgets).filter((k) => !summary.byCategory.some((c) => c.key === k)).map((k) => ({ ...ledgerCategory(k), key: k, amount: 0 }))];
  const cats = LEDGER_CATEGORIES.filter((c) => c.type === form?.type);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.ledgerBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: fabClearance(t), gap: t.space[4] }}>
        <ModuleHeader title="家計簿" testID="ledger-switch" />
        <SegmentedControl value={scope} onChange={setScope} options={[{ value: 'shared', label: '家庭共用' }, { value: 'personal', label: '我的個人帳' }]} testID="ledger-scope" />
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} label="解鎖以查看個人帳" /> : (<>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="上個月" onPress={() => setMonth((m) => shiftMonth(m, -1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="back" size={22} color={t.c.ink2} /></Pressable>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="ledger-month">{monthLabel(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下個月" onPress={() => setMonth((m) => shiftMonth(m, 1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="forward" size={22} color={t.c.ink2} /></Pressable>
        </View>

        {/* issue 226：家計簿的主紙是一張發票收據 */}
        <Paper variant="receipt" pageBg={t.c.ledgerBg} testID="ledger-hero" style={{ marginHorizontal: t.space[2] }}>
          <PaperText kind="title" style={{ textAlign: 'center' }}>本月收支</PaperText>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: t.space[1], borderBottomWidth: 1, borderStyle: 'dashed', borderColor: t.c.paperRule }}>
            <PaperText kind="muted">收入</PaperText><Text style={[t.type.bodyStrong, { color: t.c.paperInk }]}>{formatNtd(summary.income)}</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: t.space[1], borderBottomWidth: 1, borderStyle: 'dashed', borderColor: t.c.paperRule }}>
            <PaperText kind="muted">結餘</PaperText><Text style={[t.type.bodyStrong, { color: t.c.paperInk }]}>{formatNtd(summary.balance)}</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <PaperText kind="title">支出</PaperText>
            <PaperText kind="number" testID="ledger-expense">{formatNtd(summary.expense)}</PaperText>
          </View>
        </Paper>

        <Pressable accessibilityRole="button" onPress={() => router.push('/ledger/bills')} testID="ledger-bills" style={{ backgroundColor: t.c.surface, borderColor: t.c.ledgerBorder, borderWidth: 1, borderRadius: t.radius.lg, padding: t.space[4], flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <Icon name="tax" size={20} color={t.c.ledgerStrong} />
          <View style={{ flex: 1 }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>固定支出・{formatNtd(billSum.total)}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="ledger-bills-pending">{billData.bills.length ? `本月待繳 ${billSum.pending} 筆` : '電費、管理費、保險、稅費…截止前提醒'}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={[t.type.control, { color: t.accent }]}>{billData.bills.length ? '查看' : '設定'}</Text><Icon name="forward" size={16} color={t.accent} /></View>
        </Pressable>

        {summary.pending.length ? (
          <Pressable accessibilityRole="button" onPress={() => openEdit(summary.pending[0])} testID="ledger-pending" style={{ backgroundColor: t.c.ledgerTint, borderRadius: t.radius.lg, padding: t.space[4], flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[t.type.control, { color: t.c.ledgerStrong, flex: 1 }]}>{summary.pending.length} 筆金額待補，不計入合計</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={[t.type.control, { color: t.accent }]}>補上</Text><Icon name="forward" size={16} color={t.accent} /></View>
          </Pressable>
        ) : null}

        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>分類與預算</Text>
          {!catRows.length ? <EmptyState icon="budget" text="這個月還沒有支出。" /> : null}
          {catRows.map((c) => {
            const budget = budgets[c.key];
            const st = budgetState(c.amount, budget);
            const barColor = st === 'over' ? t.c.danger : st === 'warn' ? t.c.caution : (t.c[c.color as keyof typeof t.c] as string);
            const ratio = budget ? Math.min(1, c.amount / budget) : c.amount / maxCat;
            return (
              <View key={c.key} style={{ gap: 4 }} testID={`cat-${c.key}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                  <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{c.name}</Text>
                  {st === 'over' ? <Text style={[t.type.caption, { color: t.c.danger }]}>超出 {formatNtd(c.amount - budget!)}</Text> : null}
                  <Text style={[t.type.bodyStrong, { color: st === 'over' ? t.c.danger : t.c.ink }]}>
                    {formatNtd(c.amount)}{budget ? <Text style={[t.type.caption, { color: t.c.muted }]}> / {formatNtd(budget)}</Text> : null}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.ledgerBorder }}>
                  <View style={{ width: `${ratio * 100}%`, height: 6, borderRadius: 3, backgroundColor: barColor }} />
                </View>
              </View>
            );
          })}
        </View>

        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>明細・{list.length}</Text>
          {!list.length ? <EmptyState icon="wallet" text={scope === 'personal' ? '沒有個人帳。個人帳只有你看得到，家人的裝置上解不開。' : '沒有紀錄，按右下 ＋ 記一筆。完成採購也會自動記帳。'} /> : null}
          <SwipeGroup>
            {list.map((e) => {
              const c = ledgerCategory(e.category, e.type);
              return (
                <SwipeRow key={e.id} id={e.id} testID={`entry-${e.note || c.name}`} onPress={() => openRow(e)} actions={[{ label: '編輯', icon: 'edit', onPress: () => openEdit(e) }, { label: '刪除', icon: 'delete', onPress: () => remove(e) }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                    <IconTile name={LEDGER_ICON[e.category] ?? 'other'} tint={t.c[c.tint as keyof typeof t.c] as string} color={t.c[c.color as keyof typeof t.c] as string} />
                    <View style={{ flex: 1 }}>
                      <Text style={[t.type.body, { color: t.c.ink }]} numberOfLines={1}>{e.note || c.name}</Text>
                      <Text style={[t.type.caption, { color: t.c.muted }]}>{e.note ? `${c.name}・` : ''}{e.date.slice(5).replace('-', '/')}・{paymentName(e.paymentMethod)}{e.source === 'Purchase' ? '・採購' : ''}</Text>
                    </View>
                    <Text style={[t.type.bodyStrong, { color: e.amount == null ? t.c.ledgerStrong : e.type === 'Income' ? t.c.inventory : t.c.ink }]}>
                      {e.amount == null ? '待補' : `${e.type === 'Income' ? '+' : '-'}${formatNtd(e.amount)}`}
                    </Text>
                  </View>
                </SwipeRow>
              );
            })}
          </SwipeGroup>
        </View>
        </>)}
      </ScrollView>
      <Fab label="記一筆" onPress={openNew} testID="entry-add" />

      <QuickEntrySheet visible={quick} onClose={() => setQuick(false)} defaultPersonal={scope === 'personal' ? true : undefined} />
      <BottomSheet visible={!!form} onClose={() => setForm(null)} title={form?.editing ? '編輯帳目' : '記一筆'} testID="entry-sheet" footer={<Button label="儲存" block onPress={save} testID="entry-save" />}>
        {form ? (
          <>
            <SegmentedControl value={form.type} onChange={(v) => setForm({ ...form, type: v, category: v === 'Income' ? 'salary' : 'dining' })} options={[{ value: 'Expense', label: '支出' }, { value: 'Income', label: '收入' }]} testID="entry-type" />
            <FormField label="金額" value={form.amount} onChangeText={(v) => setForm({ ...form, amount: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder="NT$" error={formError} testID="entry-amount" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
              {cats.map((c) => <Chip key={c.key} role="radio" icon={LEDGER_ICON[c.key]} label={c.name} selected={form.category === c.key} onPress={() => setForm({ ...form, category: c.key })} testID={`entry-cat-${c.key}`} />)}
            </View>
            <FormField label="說明" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} placeholder="例：家庭晚餐" testID="entry-note" />
            <DateField label="日期" value={form.date} onChange={(v) => setForm({ ...form, date: v })} quick={false} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {PAYMENT_METHODS.map((p) => <Chip key={p.key} role="radio" icon={PAY_ICON[p.key]} label={p.name} selected={form.pay === p.key} onPress={() => setForm({ ...form, pay: p.key })} />)}
            </View>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Chip role="radio" label="家庭共用" selected={!form.personal} onPress={() => setForm({ ...form, personal: false })} />
              <Chip role="radio" label="個人（只有我看得到）" selected={form.personal} onPress={() => setForm({ ...form, personal: true })} testID="entry-personal" />
            </View>
            {form.editing?.source === 'Purchase' ? <Text style={[t.type.caption, { color: t.c.muted }]}>來自採購；修改或刪除帳目不影響入庫紀錄。</Text> : null}
          </>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}
