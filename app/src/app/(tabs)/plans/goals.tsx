import { addDays, formatNtd, groupByMonth, todayTaipei } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, BottomSheet, Button, Chip, DateField, EmptyState, Fab, fabClearance, FormField, isIsoDate, ModuleHeader, MonthHeader, Notice, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { goalViews, type GoalView } from '../../../data/plans';
import { depositsOf } from '../../../data/history';
import { liveRows } from '../../../data/sync';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { useToday } from '../../../data/today';

const COLORS = ['plans', 'member1', 'member3', 'ledger', 'vehicle'] as const;

/** 儲蓄目標：每月需存、落後判斷；存入寫入家計簿轉帳（不計支出） */
export default function PlanGoals() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const { goals, unassigned } = useMemo(() => goalViews(sync, today), [sync, today]);
  const [form, setForm] = useState<{ editing: GoalView | null; name: string; amount: string; date: string; color: string } | null>(null);
  const [error, setError] = useState<string>();
  const [depositFor, setDepositFor] = useState<GoalView | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const names = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const deposits = useMemo(() => (depositFor ? depositsOf(sync, depositFor.id, (id) => (id ? names.get(id) ?? null : null)) : []), [sync, depositFor, names]);

  const save = () => {
    if (!form) return;
    if (!isIsoDate(form.date)) return setError('日期格式不正確');
    const m = mutations.saveGoal(form.editing, { name: form.name, targetAmount: Number(form.amount) || 0, targetDate: form.date, color: form.color, startDate: form.editing?.startDate ?? today });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: form.editing ? '已更新目標' : `已新增目標「${form.name.trim()}」` });
    setForm(null);
  };
  const doDeposit = () => {
    if (!depositFor) return;
    const m = mutations.deposit(depositFor, Number(amount) || 0, today, me?.id ?? null);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: `已存入「${depositFor.name}」${formatNtd(Number(amount))}（家計簿記為轉帳）`, onUndo: async () => mutate(mutations.undoDeposit(m.ids!.id, m.ids!.entryId)) });
    setDepositOpen(false);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: fabClearance(t), gap: t.space[3] }}>
        <ModuleHeader title="儲蓄目標" />
        {unassigned > 0 ? <Notice tone="info" text={`未分配 ${formatNtd(unassigned)}：來自已刪除的目標`} /> : null}
        {!goals.length ? <EmptyState icon="goal" text="還沒有目標。例：明年暑假旅行 NT$ 60,000，每月會算出需要存多少。按右下 ＋ 新增。" /> : null}
        <SwipeGroup>
          {goals.map((g) => {
            const color = t.c[g.color as keyof typeof t.c] as string ?? t.accent;
            return (
              <SwipeRow key={g.id} id={g.id} testID={`goal-${g.name}`} onPress={() => { setAmount(g.status.monthly ? String(g.status.monthly) : ''); setError(undefined); setDepositFor(g); setDepositOpen(true); }} actions={[
                { label: '編輯', icon: 'edit', onPress: () => setForm({ editing: g, name: g.name, amount: String(g.targetAmount), date: g.targetDate, color: g.color }) },
                { label: '刪除', icon: 'delete', onPress: () => { mutate(mutations.deleteGoal(g.id)); toast.show({ message: `已刪除「${g.name}」，已存金額轉為未分配`, onUndo: async () => mutate(mutations.restoreGoal(g.id)) }); } },
              ]}>
                <View style={{ gap: t.space[2], paddingVertical: t.space[1] }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{g.name}</Text>
                    {g.status.done ? <Badge label="已達成" tone="ok" /> : g.status.behind ? <Badge label="落後" tone="danger" /> : null}
                  </View>
                  <View style={{ height: 8, borderRadius: 4, backgroundColor: t.c.plansBorder }}>
                    <View style={{ width: `${g.status.progress * 100}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
                  </View>
                  <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`goal-detail-${g.name}`}>
                    {formatNtd(g.saved)} / {formatNtd(g.targetAmount)}・{formatDate(g.targetDate)}{g.status.done ? '' : `・每月需存 ${formatNtd(g.status.monthly)}`}
                  </Text>
                </View>
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        {goals.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>點目標可以存入；存入會在家計簿記為「儲蓄」轉帳，不算支出。</Text> : null}
      </ScrollView>
      <Fab label="新增目標" onPress={() => { setError(undefined); setForm({ editing: null, name: '', amount: '', date: addDays(today, 180), color: 'plans' }); }} testID="goal-add" />

      <BottomSheet visible={!!form} onClose={() => setForm(null)} title={form?.editing ? '編輯目標' : '新增目標'} testID="goal-sheet" footer={<Button label="儲存" block onPress={save} testID="goal-save" />}>
        {form ? (
          <>
            <FormField label="名稱" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="例：暑假旅行" error={error} testID="goal-name" />
            <FormField label="目標金額" value={form.amount} onChangeText={(v) => setForm({ ...form, amount: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder="NT$" testID="goal-amount" />
            <DateField label="目標日" value={form.date} onChange={(v) => setForm({ ...form, date: v })} testID="goal-date" />
            <Text style={[t.type.label, { color: t.c.ink2 }]}>顏色</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="顏色" style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              {COLORS.map((c) => <Chip key={c} role="radio" swatch={t.c[c]} label={{ plans: '玫瑰', member1: '青綠', member3: '藍', ledger: '金', vehicle: '靛' }[c]} selected={form.color === c} onPress={() => setForm({ ...form, color: c })} testID={`goal-color-${c}`} />)}
            </View>
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={depositOpen} onClose={() => setDepositOpen(false)} title={`存入「${depositFor?.name ?? ''}」`} testID="deposit-sheet" footer={<Button label="存入" block onPress={doDeposit} testID="deposit-save" />}>
        <FormField label="金額" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="NT$" error={error} testID="deposit-amount" />
        {depositFor && !depositFor.status.done ? <Text style={[t.type.caption, { color: t.c.muted }]}>建議每月 {formatNtd(depositFor.status.monthly)}，還剩 {depositFor.status.monthsLeft} 個月</Text> : null}
        <View style={{ gap: 0, marginTop: t.space[2] }} testID="deposit-history">
          <Text style={[t.type.label, { color: t.c.ink2, marginBottom: t.space[1] }]}>存入明細{deposits.length ? `・${deposits.length} 筆` : ''}</Text>
          {!deposits.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有存入紀錄。</Text> : null}
          {groupByMonth(deposits.slice(0, 24), todayTaipei(), (d) => d.date, (d) => d.amount).map((g) => (
            <View key={g.month} testID={`deposit-month-${g.month}`}>
              <MonthHeader label={g.label} count={g.count} total={g.total} background={t.c.surface} />
              {g.rows.map((d) => (
                <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2], borderTopWidth: 1, borderTopColor: t.c.divider }}>
                  <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>{formatDate(d.date)}{d.byName ? `・${d.byName}` : ''}</Text>
                  <Text style={[t.type.bodyStrong, { color: d.amount < 0 ? t.c.danger : t.c.ink }]}>{d.amount < 0 ? '−' : '+'}{formatNtd(Math.abs(d.amount))}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`刪除 ${formatDate(d.date)} 的存入`} hitSlop={8} testID={`deposit-del-${d.date}`} onPress={() => {
                    mutate(mutations.undoDeposit(d.id, d.ledgerEntryId));
                    toast.show({ message: `已刪除 ${formatDate(d.date)} 的存入 ${formatNtd(d.amount)}`, onUndo: async () => mutate(mutations.restoreDeposit(d.id, d.ledgerEntryId)) });
                  }}>
                    <Text style={[t.type.control, { color: t.c.danger }]}>刪除</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ))}
        </View>
      </BottomSheet>
    </SafeAreaView>
  );
}
