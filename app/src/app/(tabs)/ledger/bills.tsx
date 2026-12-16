import { BILL_FREQUENCY_LABEL, billDueText, billPeriodLabel, formatNtd, ledgerCategory, monthBillSummary, nextOccurrence, type BillDue, type BillLike } from '@home/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, EmptyState, Fab, fabClearance, ModuleHeader, Notice, SegmentedControl, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { IconTile } from '../../../components/Icon';
import { billMonth } from '../../../data/bills';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { SensitiveGate, useSensitiveScreen } from '../../../features/AppLock';
import { BILL_TONE, BillSheet, dueBadge, PayBillSheet, useBills } from '../../../features/BillSheets';
import { LEDGER_ICON } from '../../../features/icons';
import { useTheme } from '../../../theme';


/**
 * 固定支出（#81）：快到期（依截止日）、本月待繳、全部清單（左滑編輯／暫停／刪除）；新增用 BottomSheet＋範本 chips。
 * 家庭共用與個人帳分開；個人帳只有本人看得到（個人金鑰加密），也只在本人裝置提醒。
 */
export default function Bills() {
  const t = useTheme();
  const toast = useToast();
  const params = useLocalSearchParams<{ pay?: string; add?: string }>();
  const { mutate, sealPrivate } = useSession();
  const today = useToday();
  const [scope, setScope] = useState<'shared' | 'personal'>('shared');
  const sensitive = useSensitiveScreen(scope === 'personal');
  const all = useBills(today, true);
  const mine = (b: BillLike) => (scope === 'personal' ? !!b.ownerUserId : !b.ownerUserId);
  const bills = all.bills.filter(mine);
  const urgent = all.urgent.filter((d) => mine(d.bill));
  const month = useMemo(() => billMonth(bills, all.payments, today.slice(0, 7), today, all.cal), [bills, all.payments, today, all.cal]);
  const sum = monthBillSummary(month);
  const monthPending = month.filter((d) => d.status !== 'paid' && d.status !== 'skipped' && !urgent.some((u) => u.bill.id === d.bill.id && u.period === d.period));
  const [paying, setPaying] = useState<BillDue | null>(null);
  const [sheet, setSheet] = useState<{ editing: BillLike | null } | null>(null);

  // 推播、今天頁、建議卡進來：?pay=<帳單>:<期別> 直接開「已繳」
  useEffect(() => {
    if (!params.pay) return;
    const [id, period] = params.pay.split(':');
    const d = all.dues.find((x) => x.bill.id === id && x.period === period);
    if (d) { setScope(d.bill.ownerUserId ? 'personal' : 'shared'); setPaying(d); }
  }, [params.pay, all.dues.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.add) setSheet({ editing: null }); }, [params.add]);

  const pause = (b: BillLike) => {
    const m = mutations.pauseBill(b, !b.active, sealPrivate);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: b.active ? `已暫停「${b.name}」，不再提醒` : `已恢復「${b.name}」`, onUndo: async () => { const r = mutations.pauseBill({ ...b }, b.active, sealPrivate); if (typeof r !== 'string') mutate(r); } });
  };
  const remove = (b: BillLike) => {
    mutate(mutations.deleteBill(b.id));
    toast.show({ message: `已刪除「${b.name}」（繳費紀錄與帳目保留）`, onUndo: async () => mutate(mutations.restoreBill(b.id)) });
  };
  const skip = (d: BillDue) => {
    const m = mutations.skipBillPeriod(d.bill, d.period, today, sealPrivate);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: `已略過「${d.bill.name}」${billPeriodLabel(d.bill, d.period)}`, onUndo: async () => mutate(mutations.undoCreates(m)) });
  };

  const DueRow = ({ d }: { d: BillDue }) => {
    const c = ledgerCategory(d.bill.category);
    return (
      <SwipeRow id={`${d.bill.id}:${d.period}`} testID={`bill-due-${d.bill.name}`} onPress={() => setPaying(d)} actions={[{ label: '已繳', icon: 'done', onPress: () => setPaying(d) }, { label: '略過這期', icon: 'postpone', onPress: () => skip(d) }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <IconTile name={LEDGER_ICON[d.bill.category] ?? 'other'} tint={t.c[c.tint as keyof typeof t.c] as string} color={t.c[c.color as keyof typeof t.c] as string} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[t.type.body, { color: t.c.ink }]} numberOfLines={1}>{d.bill.name}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{billDueText(d)}{d.unknown ? '・假日資料未更新，未順延' : ''}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Text style={[t.type.bodyStrong, { color: d.amount == null ? t.c.ledgerStrong : t.c.ink }]}>{d.amount == null ? '待輸入' : formatNtd(d.amount)}</Text>
            <Badge label={dueBadge(d)} tone={BILL_TONE[d.status]} />
          </View>
        </View>
      </SwipeRow>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.ledgerBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: fabClearance(t), gap: t.space[4] }}>
        <ModuleHeader title="固定支出" testID="bills-switch" />
        <SegmentedControl value={scope} onChange={setScope} options={[{ value: 'shared', label: '家庭共用' }, { value: 'personal', label: '我的個人帳' }]} testID="bills-scope" />
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} label="解鎖以查看個人帳" /> : (<>
          <View style={{ backgroundColor: t.c.ledgerHero, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[2] }} testID="bills-hero">
            <Text style={[t.type.label, { color: t.c.ledgerHeroMuted }]}>本月固定支出</Text>
            <Text style={[t.type.display, { color: t.c.ledgerOnHero }]} testID="bills-total">{formatNtd(sum.total)}</Text>
            <Text style={[t.type.caption, { color: t.c.ledgerHeroMuted }]} testID="bills-pending">待繳 {sum.pending} 筆{sum.unknownAmount ? `・${sum.unknownAmount} 筆金額待輸入` : ''}</Text>
          </View>
          {all.cal == null && bills.length ? <Notice tone="info" text="假日資料未更新：截止日遇假日暫不順延，連線後自動更新。" testID="bills-no-calendar" /> : null}

          <View style={{ gap: t.space[2] }} testID="bills-urgent">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>快到期・{urgent.length}</Text>
            {!urgent.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>近期沒有要繳的。截止前會提醒（預設前 7 天、前 1 天）。</Text> : null}
            <SwipeGroup>{urgent.map((d) => <DueRow key={`${d.bill.id}:${d.period}`} d={d} />)}</SwipeGroup>
          </View>

          {monthPending.length ? (
            <View style={{ gap: t.space[2] }} testID="bills-month">
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>本月待繳・{monthPending.length}</Text>
              <SwipeGroup>{monthPending.map((d) => <DueRow key={`${d.bill.id}:${d.period}`} d={d} />)}</SwipeGroup>
            </View>
          ) : null}

          <View style={{ gap: t.space[2] }} testID="bills-all">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>全部・{bills.length}</Text>
            {!bills.length ? <EmptyState icon="tax" text={scope === 'personal' ? '沒有個人的固定支出。個人帳只有你看得到，也只在你的裝置提醒。' : '還沒有固定支出。按右下「新增」從範本加入電費、管理費、稅費…'} /> : null}
            <SwipeGroup>
              {bills.map((b) => {
                const c = ledgerCategory(b.category);
                const next = nextOccurrence(b, today, all.cal);
                return (
                  <SwipeRow key={b.id} id={b.id} testID={`bill-${b.name}`} onPress={() => setSheet({ editing: b })} actions={[{ label: '編輯', icon: 'edit', onPress: () => setSheet({ editing: b }) }, { label: b.active ? '暫停' : '恢復', icon: 'postpone', onPress: () => pause(b) }, { label: '刪除', icon: 'delete', onPress: () => remove(b) }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: b.active ? 1 : 0.55 }}>
                      <IconTile name={LEDGER_ICON[b.category] ?? 'other'} tint={t.c[c.tint as keyof typeof t.c] as string} color={t.c[c.color as keyof typeof t.c] as string} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[t.type.body, { color: t.c.ink }]} numberOfLines={1}>{b.name}</Text>
                        <Text style={[t.type.caption, { color: t.c.muted }]}>{BILL_FREQUENCY_LABEL[b.frequency]}・{b.active ? (next ? `下次 ${billDueText({ ...next, due: next.date })}` : '') : '已暫停'}</Text>
                      </View>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{b.estimate ? '依上期' : b.amount != null ? formatNtd(b.amount) : ''}</Text>
                    </View>
                  </SwipeRow>
                );
              })}
            </SwipeGroup>
          </View>
        </>)}
      </ScrollView>
      <Fab label="新增" onPress={() => setSheet({ editing: null })} testID="bill-add" />
      <BillSheet visible={!!sheet} editing={sheet?.editing ?? null} defaultPersonal={scope === 'personal'} onClose={() => setSheet(null)} show={toast.show} />
      <PayBillSheet due={paying} onClose={() => setPaying(null)} show={toast.show} />
    </SafeAreaView>
  );
}
