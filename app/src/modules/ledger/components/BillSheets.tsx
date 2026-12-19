import {
  BILL_FREQUENCY_LABEL, BILL_GROUP_LABEL, licenseTaxPlan, BILL_TEMPLATES, billMonths, billPeriodLabel, BILL_REMIND_DAYS, formatNtd, LEDGER_CATEGORIES, monthsFrom, PAYMENT_METHODS, todayTaipei,
  type BillDue, type BillFrequency, type BillStatus, BILL_STATUS_LABEL, type BillGroup, type BillLike, type BillTemplate,
} from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { type BadgeTone, BottomSheet, Button, Chip, DateField, FormField, Icon, isIsoDate, SegmentedControl, type ToastOptions } from '../../../components';
import { allOpenDues, billCalendar, billVehicle, billViews, estimateAmount, lastPaymentMethod, paymentViews, urgentDues, vehicleFeeEstimate, type BillFields } from '../bills';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { vehicles } from '../../vehicle/data';
import { useTheme } from '../../../theme';
import { LEDGER_ICON, PAY_ICON } from '../../../features/icons';
import { useBillCalendarTick } from './useBillCalendar';

/**
 * 固定支出（#81）共用：這台裝置看得到的帳單（共用＋本人的個人帳）、繳費紀錄、待繳。
 * 個人帳只有本人裝置解得開（session.openPrivate）。
 */
export function useBills(today: string, refreshCalendar = false) {
  const { sync, me, openPrivate } = useSession();
  const tick = useBillCalendarTick(refreshCalendar);
  return useMemo(() => {
    const bills = billViews(sync, me?.id ?? null, openPrivate);
    const payments = paymentViews(sync, me?.id ?? null, openPrivate);
    const dues = allOpenDues(bills, payments, today, billCalendar());
    return { bills, payments, dues, urgent: urgentDues(dues), cal: billCalendar() };
  }, [sync, me, openPrivate, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

type Show = (o: ToastOptions) => void;

export const BILL_TONE: Record<BillStatus, BadgeTone> = { overdue: 'danger', today: 'danger', soon: 'warning', later: 'neutral', paid: 'ok', skipped: 'neutral' };
export const dueBadge = (d: BillDue) => (d.status === 'overdue' ? `逾期 ${-d.daysLeft} 天` : d.status === 'soon' ? (d.daysLeft === 1 ? '明天截止' : `${d.daysLeft} 天後`) : BILL_STATUS_LABEL[d.status]);

/**
 * 標記已繳：帶入金額（固定或上期，可改；沒有上期時要輸入）、日期、付款方式（記住上次）→ 記一筆支出＋繳費紀錄（同一個 operationId），提示列可復原。
 * 也可以「略過這期」（不記帳，逾期提醒不再出現）。
 */
export function PayBillSheet({ due, onClose, show, aboveNav }: { due: BillDue | null; onClose: () => void; show: Show; aboveNav?: boolean }) {
  const t = useTheme();
  const { sync, mutate, me, openPrivate, sealPrivate } = useSession();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayTaipei());
  const [pay, setPay] = useState('Cash');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!due) return;
    const payments = paymentViews(sync, me?.id ?? null, openPrivate);
    const a = estimateAmount(due.bill, payments, due.period);
    setAmount(a != null ? String(a) : '');
    setDate(todayTaipei());
    setPay(lastPaymentMethod(due.bill, payments));
    setError(undefined);
  }, [due]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!due) return null;
  const b = due.bill;
  const save = () => {
    const n = Number(amount);
    if (!(n > 0)) return setError(amount ? '金額需大於 0' : '沒有上期金額，請輸入這期金額');
    if (!isIsoDate(date)) return setError('日期格式不正確');
    const m = mutations.payBill(b, due.period, { amount: n, date, paymentMethod: pay }, me?.id ?? null, sealPrivate, billVehicle(sync, b));
    if (typeof m === 'string') return setError(m);
    mutate(m);
    show({ aboveNav, message: `已繳「${b.name}」${formatNtd(n)}，已記入家計簿`, onUndo: async () => mutate(mutations.undoCreates(m)) });
    onClose();
  };
  const skip = () => {
    const m = mutations.skipBillPeriod(b, due.period, todayTaipei(), sealPrivate);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    show({ aboveNav, message: `已略過「${b.name}」${billPeriodLabel(b, due.period)}`, onUndo: async () => mutate(mutations.undoCreates(m)) });
    onClose();
  };
  return (
    <BottomSheet visible onClose={onClose} title={`已繳・${b.name}`} testID="bill-pay-sheet" footer={
      <View style={{ gap: t.space[2] }}>
        <Button label="記入家計簿" block onPress={save} testID="bill-pay-save" />
        <Button label="略過這期（不記帳）" variant="outline" block onPress={skip} testID="bill-pay-skip" />
      </View>
    }>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{billPeriodLabel(b, due.period)}・{b.ownerUserId ? '個人帳（只有你看得到）' : '家庭共用'}{billVehicle(sync, b) ? `・同時記入「${billVehicle(sync, b)!.name}」稅費紀錄` : ''}</Text>
      <FormField label="金額" value={amount} onChangeText={(v) => { setAmount(v.replace(/\D/g, '')); setError(undefined); }} keyboardType="number-pad" placeholder="NT$" error={error} hint={b.estimate ? '依上期帶入，可改' : '固定金額，可改'} testID="bill-pay-amount" />
      <DateField label="繳費日" value={date} onChange={setDate} quick={false} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {PAYMENT_METHODS.map((p) => <Chip key={p.key} role="radio" icon={PAY_ICON[p.key]} label={p.name} selected={pay === p.key} onPress={() => setPay(p.key)} />)}
      </View>
    </BottomSheet>
  );
}

interface Form {
  template: string | null;
  name: string; kind: BillLike['kind']; category: string; frequency: BillFrequency; months: number[]; dueDay: string; windowStart: string; dueOffset: number;
  amount: string; estimate: boolean; remindDays: number[]; vehicleId: string | null; taxKey: BillLike['taxKey']; personal: boolean; paymentMethod: string;
}
const blank = (): Form => ({ template: null, name: '', kind: 'Other', category: 'other', frequency: 'Monthly', months: [], dueDay: '10', windowStart: '', dueOffset: 0, amount: '', estimate: false, remindDays: [...BILL_REMIND_DAYS], vehicleId: null, taxKey: null, personal: false, paymentMethod: 'Cash' });
const fromTemplate = (tp: BillTemplate, personal: boolean): Form => ({
  template: tp.key, name: tp.name, kind: tp.kind, category: tp.category, frequency: tp.frequency, months: tp.months, dueDay: String(tp.dueDay), windowStart: tp.windowStart ? String(tp.windowStart) : '', dueOffset: tp.dueOffset ?? 0,
  amount: '', estimate: tp.estimate, remindDays: [...BILL_REMIND_DAYS], vehicleId: null, taxKey: tp.taxKey ?? null, personal, paymentMethod: 'Cash',
});
const GROUPS: BillGroup[] = ['life', 'insurance', 'tax', 'business'];
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const REMIND_CHOICES = [14, 7, 3, 1, 0];

/** 新增／編輯固定支出：範本 chips（期間與金額可改）；牌照稅、燃料費選車依排氣量估算；車險沿用車輛保單 */
export function BillSheet({ visible, editing, defaultPersonal, onClose, show }: { visible: boolean; editing: BillLike | null; defaultPersonal?: boolean; onClose: () => void; show: Show }) {
  const t = useTheme();
  const { sync, mutate, me, sealPrivate } = useSession();
  const [f, setF] = useState<Form>(blank());
  const [error, setError] = useState<string>();
  const [tplOpen, setTplOpen] = useState(false);
  const cars = useMemo(() => vehicles(sync), [sync]);
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    setTplOpen(false);
    setF(editing ? {
      template: null, name: editing.name, kind: editing.kind, category: editing.category, frequency: editing.frequency, months: editing.months, dueDay: String(editing.dueDay), windowStart: editing.windowStart ? String(editing.windowStart) : '',
      dueOffset: editing.dueOffset ?? 0, amount: editing.amount != null ? String(editing.amount) : '', estimate: editing.estimate, remindDays: editing.remindDays, vehicleId: editing.vehicleId ?? null, taxKey: editing.taxKey ?? null,
      personal: !!editing.ownerUserId, paymentMethod: editing.paymentMethod ?? 'Cash',
    } : { ...blank(), personal: !!defaultPersonal });
  }, [visible, editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  const tp = f.template ? BILL_TEMPLATES.find((x) => x.key === f.template) : undefined;
  const needsCar = f.taxKey === 'licenseTax' || f.taxKey === 'fuelFee';
  const pickCar = (id: string) => {
    const v = cars.find((c) => c.id === id);
    const est = v ? vehicleFeeEstimate(v, f.taxKey) : null;
    // 營業用車牌照稅分 4 月、10 月兩期（每期半年稅額）；自用 4 月一期
    const plan = v && f.taxKey === 'licenseTax' ? licenseTaxPlan({ kind: v.kind, cc: v.displacement ?? null, use: v.use ?? 'private' }) : null;
    set({
      vehicleId: id, name: v ? `${v.name}${f.taxKey === 'fuelFee' ? '公路養管費' : '牌照稅'}` : f.name, ...(est != null && est > 0 ? { amount: String(est) } : {}),
      ...(plan ? { frequency: plan.frequency, months: plan.months, dueDay: String(plan.dueDay), windowStart: String(plan.windowStart) } : {}),
    });
  };
  const setFreq = (freq: BillFrequency) => {
    const start = f.months[0] ?? Number(todayTaipei().slice(5, 7));
    set({ frequency: freq, months: freq === 'Monthly' ? [] : freq === 'Yearly' ? [start] : freq === 'Custom' ? f.months : monthsFrom(freq, start) });
  };
  const toggleMonth = (m: number) => {
    if (f.frequency === 'Custom') set({ months: f.months.includes(m) ? f.months.filter((x) => x !== m) : [...f.months, m].sort((a, b) => a - b) });
    else set({ months: f.frequency === 'Yearly' ? [m] : monthsFrom(f.frequency, m) });
  };
  const carEstimate = needsCar && f.vehicleId ? (() => { const v = cars.find((c) => c.id === f.vehicleId); return v ? vehicleFeeEstimate(v, f.taxKey) : null; })() : null;
  const save = () => {
    if (needsCar && !f.vehicleId && cars.length) return setError('請選擇車輛');
    const fields: BillFields = {
      name: f.name, kind: f.kind, category: f.category, frequency: f.frequency, months: f.frequency === 'Monthly' ? [] : f.months, dueDay: Number(f.dueDay), windowStart: f.windowStart ? Number(f.windowStart) : null,
      dueOffset: f.dueOffset, amount: f.amount ? Number(f.amount) : null, estimate: f.estimate, remindDays: f.remindDays, paymentMethod: f.paymentMethod, vehicleId: f.vehicleId, policyId: editing?.policyId ?? null,
      taxKey: f.taxKey, startDate: editing?.startDate ?? todayTaipei(), active: editing?.active ?? true,
      // issue 165 保費分期：保留結束日；改了金額就不再用第一期金額
      endDate: editing?.endDate ?? null, firstAmount: editing?.firstAmount != null && editing.amount === (f.amount ? Number(f.amount) : null) ? editing.firstAmount : null,
    };
    const m = mutations.saveBill(editing, fields, f.personal ? me?.id ?? null : null, sealPrivate);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    show({ message: editing ? `已更新「${fields.name.trim()}」` : `已新增固定支出「${fields.name.trim()}」`, onUndo: editing ? undefined : async () => mutate(mutations.deleteBill(m.billId)) });
    onClose();
  };
  const cats = LEDGER_CATEGORIES.filter((c) => c.type === 'Expense');
  const monthPick = f.frequency !== 'Monthly';
  return (
    <BottomSheet visible={visible} onClose={onClose} title={editing ? '編輯固定支出' : '新增固定支出'} testID="bill-sheet" footer={<Button label="儲存" block onPress={save} testID="bill-save" />}>
      {/* issue 242：範本收成一列，打開表單先看到名稱與週期 */}
      {!editing ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: tplOpen }} onPress={() => setTplOpen((v) => !v)} testID="bill-tpl-toggle"
          style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch, paddingHorizontal: t.space[3], borderRadius: t.radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent }}>
          <Icon name="tax" size={18} color={t.accent} />
          <Text style={[t.type.control, { color: t.accent, flex: 1 }]} numberOfLines={1}>{tp ? `範本：${tp.name}（換一個）` : '從範本選（電費、管理費、稅費…）'}</Text>
          <Icon name={tplOpen ? 'chevronUp' : 'chevronDown'} size={18} color={t.accent} />
        </Pressable>
      ) : null}
      {!editing && tplOpen ? GROUPS.map((g) => (
        <View key={g} style={{ gap: t.space[1] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>{BILL_GROUP_LABEL[g]}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {BILL_TEMPLATES.filter((x) => x.group === g).map((x) => <Chip key={x.key} label={x.name} selected={f.template === x.key} onPress={() => { setF(fromTemplate(x, f.personal)); setTplOpen(false); }} testID={`bill-tpl-${x.key}`} />)}
          </View>
        </View>
      )) : null}
      {!editing && tplOpen ? <Text style={[t.type.caption, { color: t.c.muted }]}>車險請在車輛管理的保單設定（到期會提醒），這裡不重複建立。</Text> : null}
      {tp?.hint ? <Text style={[t.type.caption, { color: t.c.muted }]}>{tp.hint}</Text> : null}
      <FormField label="名稱" value={f.name} onChangeText={(v) => set({ name: v })} placeholder="例：電費" error={error} testID="bill-name" />
      {needsCar ? (
        <View style={{ gap: t.space[1] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>車輛</Text>
          {cars.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {cars.map((c) => <Chip key={c.id} role="radio" label={c.name} selected={f.vehicleId === c.id} onPress={() => pickCar(c.id)} testID={`bill-car-${c.name}`} />)}
            </View>
          ) : <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有車輛；請輸入金額，或先到車輛管理新增車輛與排氣量。</Text>}
          {f.vehicleId ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="bill-car-estimate">{carEstimate == null ? '這台車沒填排氣量（或營業用的公路養管費），請輸入金額；可到車輛管理補上排氣量。' : carEstimate === 0 ? '依規定免繳（電動車／150cc 以下機車）。' : `依排氣量估算${f.frequency === 'HalfYear' ? '每期（營業用分 4 月、10 月兩期）' : ''} ${formatNtd(carEstimate)}（依稅單為準）`}</Text> : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
        {(tp?.frequencies ?? (['Monthly', 'BiMonthly', 'Quarterly', 'HalfYear', 'Yearly', 'Custom'] as BillFrequency[])).map((fr) => <Chip key={fr} role="radio" label={BILL_FREQUENCY_LABEL[fr]} selected={f.frequency === fr} onPress={() => setFreq(fr)} testID={`bill-freq-${fr}`} />)}
      </View>
      {f.frequency === 'BiMonthly' && f.dueOffset === 0 ? (
        <SegmentedControl value={billMonths(f)[0] === 2 ? 'even' : 'odd'} onChange={(v) => set({ months: monthsFrom('BiMonthly', v === 'even' ? 2 : 1) })} options={[{ value: 'odd', label: '單月' }, { value: 'even', label: '雙月' }]} testID="bill-oddeven" />
      ) : monthPick && f.frequency !== 'BiMonthly' ? (
        <View style={{ gap: t.space[1] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>{f.frequency === 'Custom' ? '哪幾個月' : f.frequency === 'Yearly' ? '哪個月' : '從哪個月開始'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1] }}>
            {MONTHS.map((m) => <Chip key={m} role={f.frequency === 'Custom' ? 'button' : 'radio'} label={`${m} 月`} selected={f.months.includes(m)} onPress={() => toggleMonth(m)} testID={`bill-month-${m}`} />)}
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label={f.dueOffset ? `截止日（${f.dueOffset === 3 ? '次次月' : '次月'}）` : '截止日（每期幾號）'} value={f.dueDay} onChangeText={(v) => set({ dueDay: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" hint="31＝月底；遇假日順延" testID="bill-due" /></View>
        <View style={{ flex: 1 }}><FormField label="繳納期間起日（選填）" value={f.windowStart} onChangeText={(v) => set({ windowStart: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" placeholder="例：1" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Chip role="radio" label="固定金額" selected={!f.estimate} onPress={() => set({ estimate: false })} testID="bill-fixed" />
        <Chip role="radio" label="依上期估算" selected={f.estimate} onPress={() => set({ estimate: true })} testID="bill-estimate" />
      </View>
      <FormField label={f.estimate ? '預設金額（選填，沒有上期時帶入）' : '金額'} value={f.amount} onChangeText={(v) => set({ amount: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder="NT$" testID="bill-amount" />
      <View style={{ gap: t.space[1] }}>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>分類</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {cats.map((c) => <Chip key={c.key} role="radio" icon={LEDGER_ICON[c.key]} label={c.name} selected={f.category === c.key} onPress={() => set({ category: c.key })} />)}
        </View>
      </View>
      <View style={{ gap: t.space[1] }}>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>截止前提醒</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {REMIND_CHOICES.map((d) => <Chip key={d} label={d === 0 ? '當天' : `前 ${d} 天`} selected={f.remindDays.includes(d)} onPress={() => set({ remindDays: f.remindDays.includes(d) ? f.remindDays.filter((x) => x !== d) : [...f.remindDays, d] })} />)}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Chip role="radio" label="家庭共用" selected={!f.personal} onPress={() => set({ personal: false })} />
        <Chip role="radio" label="個人（只有我看得到）" selected={f.personal} onPress={() => set({ personal: true, vehicleId: needsCar ? f.vehicleId : null })} testID="bill-personal" />
      </View>
    </BottomSheet>
  );
}
