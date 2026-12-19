import { formatNtd, LEDGER_CATEGORIES, shiftMonth, suggestBudget } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, FormField, ModuleHeader, Notice, useToast } from '../../../components';
import { budgetRowHint, budgetsFor, categoryHistory, entryViews, expenseByCategory } from '../../../data/ledger';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { Icon } from '../../../components/Icon';
import { useFollowToday, useToday } from '../../../data/today';

const EXPENSE = LEDGER_CATEGORIES.filter((c) => c.type === 'Expense');

/** 預算（家庭共用）：建議值＝前 3 個月平均取整 500（不含本月）；可沿用上月；未儲存時顯示提示 */
export default function LedgerBudget() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me, openPersonal } = useSession();
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  // 換日到下個月時，原本看本月的跟著換到新的本月
  useFollowToday(today, month, setMonth);
  const saved = useMemo(() => budgetsFor(sync, month), [sync, month]);
  const entries = useMemo(() => entryViews(sync, me?.id ?? null, openPersonal).filter((e) => !e.ownerUserId), [sync, me, openPersonal]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    setDraft(Object.fromEntries(EXPENSE.map((c) => [c.key, saved[c.key] ? String(saved[c.key]) : ''])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, JSON.stringify(saved)]);
  const spent = useMemo(() => expenseByCategory(entries, month), [entries, month]);
  const dirty = EXPENSE.some((c) => (Number(draft[c.key]) || 0) !== (saved[c.key] ?? 0));
  const total = EXPENSE.reduce((n, c) => n + (Number(draft[c.key]) || 0), 0);

  const copyPrev = () => {
    const prev = budgetsFor(sync, shiftMonth(month, -1));
    if (!Object.keys(prev).length) return toast.show({ message: '上個月沒有設定預算' });
    setDraft(Object.fromEntries(EXPENSE.map((c) => [c.key, prev[c.key] ? String(prev[c.key]) : ''])));
  };
  const applyAll = () => setDraft(Object.fromEntries(EXPENSE.map((c) => {
    const s = suggestBudget(categoryHistory(entries, month, c.key));
    return [c.key, s ? String(s) : ''];
  })));
  const save = () => {
    mutate(mutations.setBudgets(month, Object.fromEntries(EXPENSE.map((c) => [c.key, Number(draft[c.key]) || 0]))));
    toast.show({ message: `已儲存 ${Number(month.slice(5))} 月預算 ${formatNtd(total)}` });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.ledgerBg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }}>
        <ModuleHeader title="預算" />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="上個月" onPress={() => setMonth((m) => shiftMonth(m, -1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="back" size={22} color={t.c.ink2} /></Pressable>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="budget-month">{month.slice(0, 4)} 年 {Number(month.slice(5))} 月・合計 {formatNtd(total)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下個月" onPress={() => setMonth((m) => shiftMonth(m, 1))} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="forward" size={22} color={t.c.ink2} /></Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          <Button label="沿用上月" variant="outline" size="sm" onPress={copyPrev} testID="budget-copy" />
          <Button label="全部套用建議" variant="outline" size="sm" onPress={applyAll} testID="budget-suggest" />
        </View>
        {EXPENSE.map((c) => {
          const suggestion = suggestBudget(categoryHistory(entries, month, c.key));
          const hint = budgetRowHint(spent[c.key] ?? 0, suggestion);
          return (
            <View key={c.key} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[3] }}>
              <View style={{ flex: 1 }}>
                <FormField label={c.name} value={draft[c.key] ?? ''} onChangeText={(v) => setDraft((d) => ({ ...d, [c.key]: v.replace(/\D/g, '') }))} keyboardType="number-pad" placeholder="不設" testID={`budget-${c.key}`} />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={[hint.spent, hint.ref].filter(Boolean).join('，')} accessibilityHint={suggestion ? '套用建議值' : undefined} disabled={!suggestion} onPress={() => setDraft((d) => ({ ...d, [c.key]: String(suggestion) }))} style={{ minHeight: t.size.touch + 4, justifyContent: 'center', width: 124, gap: 2 }} testID={`budget-hint-${c.key}`}>
                {hint.spent ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>{hint.spent}</Text> : null}
                <Text style={[t.type.caption, { color: suggestion ? t.accent : t.c.muted }]}>{hint.ref}</Text>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
      {dirty ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: t.space[4], gap: t.space[2], backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.border }}>
          <Notice tone="info" text="預算有變更，尚未儲存" testID="budget-dirty" />
          <Button label="儲存預算" block onPress={save} testID="budget-save" />
        </View>
      ) : null}
    </SafeAreaView>
  );
}
