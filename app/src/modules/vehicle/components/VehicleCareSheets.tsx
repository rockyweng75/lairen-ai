import { installmentsFor, PAY_PLAN_LABEL, payPlansFor, type PayPlan } from '@home/shared';
import { POLICY_TERMS, policyEndFor, policyTermYears,
  addDays, checkBooking, CLAIM_STATUS_LABEL, completeOdometer, DEFAULT_POLICY_REMIND, DURATION_PRESETS, formatSlot, isDateTime, ODOMETER_STEPS, POLICY_KIND_LABEL, presetEnd, presetsFor,
  renewalDraft, serviceItemStatus, todayTaipei, type ClaimStatus, type PolicyKind,
} from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, ConfirmDialog, DateField, FormField, isIsoDate, Notice, SegmentedControl } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { Icon } from '../../../components/Icon';
import { mutations, type Mutation } from '../../../data/mutations';
import { pickPhoto } from '../../../data/pickPhoto';
import { loadPhoto, savePhoto } from '../../../data/photos';
import { useSession } from '../../../data/session';
import { liveRows } from '../../../data/sync';
import { allBookings, lapseHint, serviceItemsOf, type BookingRow, type ClaimRow, type PolicyRow, type ServiceItemRow, type VehicleRow } from '../data';
import { useTheme } from '../../../theme';
import { PhotoLibraryLink, PhotoSlot } from '../../inventory/components/ItemSheet';
import { ReceiptPhotoField } from '../../inventory/components/ReceiptPhoto';

type Done = (msg: string, undo?: Mutation) => void;

const km = (n: number) => `${Math.round(n).toLocaleString('en-US')} km`;
const num = (v: string) => (v.trim() === '' ? null : Number(v));

// ── 快速里程：數字鍵盤，可只打後幾碼 ──
export function QuickOdometerSheet({ visible, vehicle, initialKm, onClose, onDone }: { visible: boolean; vehicle: VehicleRow | null; initialKm?: number | null; onClose: () => void; onDone: Done }) {
  const t = useTheme();
  const { mutate } = useSession();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    setTyped(initialKm ? String(initialKm) : '');
    setError(undefined);
  }, [visible, initialKm]);
  if (!vehicle) return null;
  const value = completeOdometer(vehicle.odometer, typed) ?? vehicle.odometer;
  const press = (k: string) => { setError(undefined); setTyped((x) => (k === 'del' ? x.slice(0, -1) : k === 'clear' ? '' : (x + k).slice(0, 7))); };
  const step = (n: number) => { setError(undefined); setTyped(String(value + n)); };
  const save = (confirmed = false) => {
    const m = mutations.updateOdometer(vehicle, value, todayTaipei(), confirmed);
    if (typeof m === 'string') {
      if (m.startsWith('confirm:')) return setConfirm(m.slice(8));
      return setError(m);
    }
    mutate(m);
    onDone(`已更新「${vehicle.name}」里程 ${km(value)}`, { label: '復原里程', ops: [{ entity: 'vehicle', entityId: vehicle.id, kind: 'patch', fields: { odometer: vehicle.odometer, odometerAt: vehicle.odometerAt } }] });
    setConfirm(null);
    onClose();
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'del'];
  return (
    <BottomSheet visible={visible} onClose={onClose} title={`快速里程・${vehicle.name}`} testID="qodo-sheet" footer={<Button label="儲存" block onPress={() => save()} testID="qodo-save" />}>
      <Text style={[t.type.caption, { color: t.c.muted }]}>上次 {km(vehicle.odometer)}（{formatDate(vehicle.odometerAt)}）・可只打後幾碼</Text>
      <Text style={[t.type.display, { color: t.c.ink, textAlign: 'center' }]} testID="qodo-value">{km(value)}</Text>
      {error ? <Notice text={error} /> : null}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        {ODOMETER_STEPS.map((n) => <Chip key={n} label={`+${n}`} onPress={() => step(n)} testID={`qodo-plus-${n}`} />)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {keys.map((k) => (
          <Pressable key={k} accessibilityRole="button" accessibilityLabel={k === 'del' ? '刪除一碼' : k === 'clear' ? '清除' : k} onPress={() => press(k)} testID={`qodo-key-${k}`}
            style={{ width: '31%', flexGrow: 1, minHeight: t.size.touch + 4, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.lg, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}>
            {k === 'del' ? <Icon name="back" size={22} color={t.c.ink} /> : <Text style={[t.type.title, { color: k === 'clear' ? t.c.muted : t.c.ink }]}>{k === 'clear' ? '清除' : k}</Text>}
          </Pressable>
        ))}
      </View>
      <ConfirmDialog visible={!!confirm} title="里程增加很多" message={confirm ?? ''} confirmLabel="確定更新" onConfirm={() => save(true)} onCancel={() => setConfirm(null)} />
    </BottomSheet>
  );
}

// ── 補登保養：日期＋項目，里程與金額選填 ──
export function LogServiceSheet({ visible, vehicle, onClose, onDone }: { visible: boolean; vehicle: VehicleRow | null; onClose: () => void; onDone: Done }) {
  const t = useTheme();
  const { sync, mutate, me } = useSession();
  const today = todayTaipei();
  const items = useMemo(() => (vehicle ? serviceItemsOf(sync, vehicle.id) : []), [sync, vehicle]);
  const [day, setDay] = useState<'today' | 'yesterday' | 'lastWeek' | 'pick'>('today');
  const [picked, setPicked] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [odo, setOdo] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string>();
  const [receipt, setReceipt] = useState<{ hash: string; uri: string } | null>(null);
  useEffect(() => {
    if (!visible || !vehicle) return;
    setReceipt(null);
    setDay('today');
    setPicked('');
    setOdo('');
    setAmount('');
    setError(undefined);
    // 快到期與已過期的項目預先勾選
    setSel(new Set(items.filter((i) => serviceItemStatus(i, vehicle.odometer, today)?.status !== 'ok').map((i) => i.id)));
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vehicle) return null;
  const date = day === 'today' ? today : day === 'yesterday' ? addDays(today, -1) : day === 'lastWeek' ? addDays(today, -7) : picked;
  const save = () => {
    if (!isIsoDate(date)) return setError('請選擇日期');
    const before = items.filter((i) => sel.has(i.id)).map((i) => ({ id: i.id, lastKm: i.lastKm, lastDate: i.lastDate }));
    const m = mutations.logService(sync, vehicle, { date, itemIds: [...sel], odometer: num(odo), amount: num(amount), note: '', photo: receipt?.hash ?? null }, me?.id ?? null, today);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    const odoBefore = num(odo) != null && num(odo)! > vehicle.odometer ? { vehicleId: vehicle.id, odometer: vehicle.odometer, odometerAt: vehicle.odometerAt } : null;
    onDone(`已補登保養（${before.length} 項）${amount ? '，並記入家計簿「交通」' : ''}`, mutations.undoLogService(m, before, odoBefore));
    onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={`補登保養・${vehicle.name}`} testID="logsvc-sheet" footer={<Button label="補登" block onPress={save} testID="logsvc-save" />}>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>日期</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {([['today', '今天'], ['yesterday', '昨天'], ['lastWeek', '上週'], ['pick', '選日期']] as const).map(([k, l]) => <Chip key={k} role="radio" label={l} selected={day === k} onPress={() => { setDay(k); setError(undefined); }} testID={`logsvc-day-${k}`} />)}
      </View>
      {day === 'pick' ? <DateField label="保養日期" value={picked} onChange={setPicked} quick={false} testID="logsvc-date" /> : <Text style={[t.type.caption, { color: t.c.muted }]}>{formatDate(date)}</Text>}
      <Text style={[t.type.label, { color: t.c.ink2 }]}>做了哪些項目</Text>
      {!items.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有保養項目，先到總覽「保修」新增。</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {items.map((i) => {
          const st = serviceItemStatus(i, vehicle.odometer, today);
          return <Chip key={i.id} label={`${i.name}${st?.status === 'over' ? '・已過期' : st?.status === 'soon' ? '・快到了' : ''}`} selected={sel.has(i.id)} onPress={() => { setError(undefined); setSel((x) => { const n = new Set(x); n.has(i.id) ? n.delete(i.id) : n.add(i.id); return n; }); }} testID={`logsvc-item-${i.name}`} />;
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="里程（選填）" value={odo} onChangeText={(v) => setOdo(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={`目前 ${vehicle.odometer.toLocaleString('en-US')}`} testID="logsvc-odo" /></View>
        <View style={{ flex: 1 }}><FormField label="金額（選填）" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="NT$，可之後補" testID="logsvc-amount" /></View>
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>沒填里程用目前里程起算；沒填金額不記帳，之後在紀錄補上。</Text>
      <ReceiptPhotoField label="保養收據" uri={receipt?.uri} testID="logsvc-receipt" onPicked={async (uri) => {
        try {
          const ph = await savePhoto(uri);
          setReceipt({ hash: ph.hash, uri });
        } catch {
          setError('照片儲存失敗，請再試一次');
        }
      }} />
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}

// ── 保單：新增／編輯／續保 ──
export function PolicySheet({ visible, vehicle, editing, renewFrom, initialKind, onClose, onDone }: { visible: boolean; vehicle: VehicleRow | null; editing: PolicyRow | null; renewFrom: PolicyRow | null; /** issue 165 新車建議新增強制險 */ initialKind?: PolicyKind; onClose: () => void; onDone: Done }) {
  const t = useTheme();
  const { sync, mutate, me } = useSession();
  const today = todayTaipei();
  const blank = { kind: 'Compulsory' as PolicyKind, insurer: '', policyNo: '', coverage: '', startDate: today, endDate: policyEndFor(today, 1), premium: '', agentName: '', agentPhone: '', remindDays: [...DEFAULT_POLICY_REMIND], photo: null as string | null, payPlan: 'Once' as PayPlan };
  const [f, setF] = useState(blank);
  const [photoUri, setPhotoUri] = useState<string | undefined>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    const src = renewFrom ? { ...renewalDraft(renewFrom), photo: null } : editing;
    setF(src ? { kind: src.kind, insurer: src.insurer, policyNo: renewFrom ? '' : src.policyNo, coverage: src.coverage, startDate: src.startDate, endDate: src.endDate, premium: src.premium != null ? String(src.premium) : '', agentName: src.agentName, agentPhone: src.agentPhone, remindDays: src.remindDays, photo: (src as PolicyRow).photo ?? null, payPlan: src.payPlan ?? 'Once' } : { ...blank, kind: initialKind ?? blank.kind });
    setPhotoUri(undefined);
    const hash = editing?.photo;
    if (hash && !renewFrom) void loadPhoto(hash).then((u) => setPhotoUri(u ?? undefined));
  }, [visible, editing, renewFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vehicle) return null;
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setError(undefined); };
  // 拍照或從相簿選擇（#79）
  const addPhoto = async (source: 'camera' | 'library') => {
    const p = await pickPhoto(source);
    if (!p) return;
    const ph = await savePhoto(p.uri);
    setPhotoUri(p.uri);
    set({ photo: ph.hash });
  };
  const save = () => {
    const fields = { kind: f.kind, insurer: f.insurer, policyNo: f.policyNo, coverage: f.coverage, startDate: f.startDate, endDate: f.endDate, premium: num(f.premium), agentName: f.agentName, agentPhone: f.agentPhone, remindDays: f.remindDays, photo: f.photo, payPlan: plans.includes(f.payPlan) ? f.payPlan : 'Once' as PayPlan };
    const m = renewFrom ? mutations.renewPolicy(sync, renewFrom, vehicle, fields, me?.id ?? null) : mutations.savePolicy(sync, editing, vehicle, fields, me?.id ?? null);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    const paid = inst ? `，${PAY_PLAN_LABEL[f.payPlan]}已加入固定支出` : fields.premium ? '，保費記入家計簿「交通・保險」' : '';
    onDone(renewFrom ? `已續保${POLICY_KIND_LABEL[f.kind]}，到期 ${formatDate(f.endDate)}${paid}` : editing ? `已更新保單${paid}` : `已新增${POLICY_KIND_LABEL[f.kind]}${paid}`);
    onClose();
  };
  const term = isIsoDate(f.startDate) && isIsoDate(f.endDate) ? policyTermYears(f.startDate, f.endDate) : null;
  const plans = isIsoDate(f.startDate) && isIsoDate(f.endDate) ? payPlansFor(f.startDate, f.endDate) : (['Once'] as PayPlan[]);
  const inst = plans.includes(f.payPlan) ? installmentsFor({ startDate: f.startDate, endDate: f.endDate, premium: num(f.premium), payPlan: f.payPlan }) : null;
  const toggleDay = (d: number) => set({ remindDays: f.remindDays.includes(d) ? f.remindDays.filter((x) => x !== d) : [...f.remindDays, d] });
  return (
    <BottomSheet visible={visible} onClose={onClose} title={renewFrom ? '續保' : editing ? '編輯保單' : '新增保單'} testID="policy-sheet" footer={<Button label={renewFrom ? '續保' : '儲存'} block onPress={save} testID="policy-save" />}>
      <SegmentedControl value={f.kind} onChange={(v) => set({ kind: v })} options={(Object.keys(POLICY_KIND_LABEL) as PolicyKind[]).map((k) => ({ value: k, label: POLICY_KIND_LABEL[k] }))} testID="policy-kind" />
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="保險公司" value={f.insurer} onChangeText={(v) => set({ insurer: v })} placeholder="例：富邦產險" testID="policy-insurer" /></View>
        <View style={{ flex: 1 }}><FormField label="保單號碼" value={f.policyNo} onChangeText={(v) => set({ policyNo: v })} autoCapitalize="characters" testID="policy-no" /></View>
      </View>
      <FormField label="險種說明（選填）" value={f.coverage} onChangeText={(v) => set({ coverage: v })} placeholder="例：乙式車體、第三人責任 300 萬" />
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><DateField label="生效日" value={f.startDate} onChange={(v) => set(term && isIsoDate(v) ? { startDate: v, endDate: policyEndFor(v, term) } : { startDate: v })} quick={false} testID="policy-start" /></View>
        <View style={{ flex: 1 }}><DateField label="到期日" value={f.endDate} onChange={(v) => set({ endDate: v })} quick={false} testID="policy-end" /></View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {POLICY_TERMS.map((n) => <Chip key={n} role="radio" label={`${n} 年期`} selected={term === n} onPress={() => isIsoDate(f.startDate) && set({ endDate: policyEndFor(f.startDate, n) })} testID={`policy-term-${n}`} />)}
        {!term ? <Chip role="radio" label="自訂" selected onPress={() => undefined} testID="policy-term-custom" /> : null}
      </View>
      <FormField label={f.payPlan === 'Once' ? '保費（選填）' : '保費總額'} value={f.premium} onChangeText={(v) => set({ premium: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder="NT$，填了會記入家計簿" error={error} testID="policy-premium" />
      {plans.length > 1 ? (
        <View style={{ gap: t.space[1] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>繳費方式</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {plans.map((p) => <Chip key={p} role="radio" label={PAY_PLAN_LABEL[p]} selected={f.payPlan === p} onPress={() => set({ payPlan: p })} testID={`policy-plan-${p}`} />)}
          </View>
          <Text style={[t.type.caption, { color: t.c.muted }]} testID="policy-plan-hint">{f.payPlan === 'Once' ? '生效日記一筆保費到家計簿' : inst ? `共 ${inst.count} 期，每期 NT$ ${inst.per.toLocaleString('en-US')}${inst.first !== inst.per ? `（第一期 NT$ ${inst.first.toLocaleString('en-US')}）` : ''}；加入固定支出，每期提醒繳費、標記已繳時記帳` : '填保費總額後自動算出每期金額'}</Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="業務員（選填）" value={f.agentName} onChangeText={(v) => set({ agentName: v })} /></View>
        <View style={{ flex: 1 }}><FormField label="電話（選填）" value={f.agentPhone} onChangeText={(v) => set({ agentPhone: v.replace(/[^\d\-+ ]/g, '') })} keyboardType="phone-pad" /></View>
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>到期前提醒</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {[60, 30, 14, 7, 1].map((d) => <Chip key={d} label={`${d} 天前`} selected={f.remindDays.includes(d)} onPress={() => toggleDay(d)} testID={`policy-remind-${d}`} />)}
      </View>
      <PhotoSlot label="保單照片" uri={photoUri} onPick={() => void addPhoto('camera')} testID="policy-photo" />
      <PhotoLibraryLink label="保單照片" onPress={() => void addPhoto('library')} testID="policy-photo-library" />
    </BottomSheet>
  );
}

// ── 理賠紀錄 ──
export function ClaimSheet({ visible, policyId, editing, onClose, onDone }: { visible: boolean; policyId: string | null; editing: ClaimRow | null; onClose: () => void; onDone: Done }) {
  const t = useTheme();
  const { mutate } = useSession();
  const [f, setF] = useState({ date: todayTaipei(), reason: '', amount: '', status: 'Open' as ClaimStatus });
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    setF(editing ? { date: editing.date, reason: editing.reason, amount: editing.amount != null ? String(editing.amount) : '', status: editing.status } : { date: todayTaipei(), reason: '', amount: '', status: 'Open' });
  }, [visible, editing]);
  if (!policyId) return null;
  const save = () => {
    const m = mutations.saveClaim(editing, policyId, { date: f.date, reason: f.reason, amount: num(f.amount), status: f.status });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    onDone(editing ? '已更新理賠紀錄' : '已新增理賠紀錄');
    onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={editing ? '編輯理賠' : '新增理賠'} testID="claim-sheet" footer={<Button label="儲存" block onPress={save} testID="claim-save" />}>
      <DateField label="日期" value={f.date} onChange={(v) => setF((x) => ({ ...x, date: v }))} />
      <FormField label="事由" value={f.reason} onChangeText={(v) => { setF((x) => ({ ...x, reason: v })); setError(undefined); }} placeholder="例：停車場擦撞" error={error} testID="claim-reason" />
      <FormField label="金額（選填）" value={f.amount} onChangeText={(v) => setF((x) => ({ ...x, amount: v.replace(/\D/g, '') }))} keyboardType="number-pad" />
      <SegmentedControl value={f.status} onChange={(v) => setF((x) => ({ ...x, status: v }))} options={(Object.keys(CLAIM_STATUS_LABEL) as ClaimStatus[]).map((k) => ({ value: k, label: CLAIM_STATUS_LABEL[k] }))} />
      {editing ? <Button label="刪除這筆理賠" variant="danger-outline" size="sm" style={{ alignSelf: 'flex-start' }} onPress={() => { mutate(mutations.deleteClaim(editing.id)); onDone('已刪除理賠紀錄', mutations.restoreClaim(editing.id)); onClose(); }} testID="claim-delete" /> : null}
    </BottomSheet>
  );
}

// ── 保養項目 ──
export function ServiceItemSheet({ visible, vehicle, editing, onClose, onDone }: { visible: boolean; vehicle: VehicleRow | null; editing: ServiceItemRow | null; onClose: () => void; onDone: Done }) {
  const t = useTheme();
  const { sync, mutate } = useSession();
  const [f, setF] = useState({ name: '', everyKm: '', everyMonths: '', lastKm: '', lastDate: '' });
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    setF(editing ? { name: editing.name, everyKm: editing.everyKm ? String(editing.everyKm) : '', everyMonths: editing.everyMonths ? String(editing.everyMonths) : '', lastKm: editing.lastKm != null ? String(editing.lastKm) : '', lastDate: editing.lastDate ?? '' } : { name: '', everyKm: '', everyMonths: '', lastKm: '', lastDate: '' });
  }, [visible, editing]);
  if (!vehicle) return null;
  const existing = new Set(serviceItemsOf(sync, vehicle.id).map((i) => i.name));
  const presets = presetsFor(vehicle.kind).filter((p) => !existing.has(p.name));
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setError(undefined); };
  const save = () => {
    if (f.lastDate && !isIsoDate(f.lastDate)) return setError('日期格式不正確');
    const m = mutations.saveServiceItem(editing, vehicle, { name: f.name, everyKm: num(f.everyKm), everyMonths: num(f.everyMonths), lastKm: num(f.lastKm), lastDate: f.lastDate || null });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    onDone(editing ? `已更新「${f.name.trim()}」` : `已新增保養項目「${f.name.trim()}」`);
    onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={editing ? '編輯保養項目' : '新增保養項目'} testID="svcitem-sheet" footer={<Button label="儲存" block onPress={save} testID="svcitem-save" />}>
      {!editing && presets.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {presets.map((p) => <Chip key={p.key} label={p.name} onPress={() => set({ name: p.name, everyKm: p.everyKm ? String(p.everyKm) : '', everyMonths: p.everyMonths ? String(p.everyMonths) : '' })} testID={`svcitem-preset-${p.key}`} />)}
        </View>
      ) : null}
      <FormField label="名稱" value={f.name} onChangeText={(v) => set({ name: v })} placeholder="例：機油" error={error} testID="svcitem-name" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>里程或月份先到為準</Text>
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="每幾 km" value={f.everyKm} onChangeText={(v) => set({ everyKm: v.replace(/\D/g, '') })} keyboardType="number-pad" testID="svcitem-km" /></View>
        <View style={{ flex: 1 }}><FormField label="每幾個月" value={f.everyMonths} onChangeText={(v) => set({ everyMonths: v.replace(/\D/g, '') })} keyboardType="number-pad" testID="svcitem-months" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="上次里程（選填）" value={f.lastKm} onChangeText={(v) => set({ lastKm: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder={vehicle.odometer.toLocaleString('en-US')} /></View>
        <View style={{ flex: 1 }}><DateField label="上次日期（選填）" value={f.lastDate} onChange={(v) => set({ lastDate: v })} quick={false} /></View>
      </View>
    </BottomSheet>
  );
}

// ── 預約用車：只要時間 ──
export function BookingSheet({ visible, list, editing, initial, onClose, onDone }: { visible: boolean; list: VehicleRow[]; editing: BookingRow | null; initial: { vehicleId?: string; date?: string; time?: string; kind?: 'Use' | 'Block' } | null; onClose: () => void; onDone: Done }) {
  const t = useTheme();
  const { sync, mutate, me, sealPrivate, openPrivate } = useSession();
  const today = todayTaipei();
  const members = useMemo(() => new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((m) => [m.id, m.displayName])), [sync]);
  const [vehicleId, setVehicleId] = useState('');
  const [kind, setKind] = useState<'Use' | 'Block'>('Use');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('09:00');
  const [end, setEnd] = useState('');
  const [preset, setPreset] = useState<string>('3h');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    if (editing) {
      setVehicleId(editing.vehicleId);
      setKind(editing.kind);
      setDate(editing.start.slice(0, 10));
      setTime(editing.start.slice(11, 16));
      setEnd(editing.end);
      setPreset('');
      const row = liveRows<{ id: string; sealed: string; ownerUserId: string }>(sync, 'bookingNote').find((n) => n.id === editing.id && n.ownerUserId === me?.id);
      setNote(row ? openPrivate<{ note: string }>(row.sealed)?.note ?? '' : '');
    } else {
      const k = initial?.kind ?? 'Use';
      setVehicleId(initial?.vehicleId ?? list[0]?.id ?? '');
      setKind(k);
      setDate(initial?.date ?? today);
      const st = `${initial?.date ?? today}T${initial?.time ?? '09:00'}`;
      setTime(initial?.time ?? '09:00');
      setPreset(k === 'Block' ? 'day' : '3h');
      setEnd(presetEnd(st, k === 'Block' ? 'day' : 180));
      setNote('');
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = `${date}T${time}`;
  const choose = (key: string) => {
    const p = DURATION_PRESETS.find((x) => x.key === key)!;
    setPreset(key);
    if (isDateTime(start)) setEnd(presetEnd(start, p.minutes));
    setError(undefined);
  };
  useEffect(() => {
    // 改開始時間時，時長快捷跟著移動
    const p = DURATION_PRESETS.find((x) => x.key === preset);
    if (p && isDateTime(start)) setEnd(presetEnd(start, p.minutes));
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = { member: (id: string) => members.get(id) ?? '家人', vehicle: (id: string) => list.find((v) => v.id === id)?.name ?? '車' };
  const live = vehicleId && me ? checkBooking(allBookings(sync), { id: editing?.id, vehicleId, memberId: editing?.memberId ?? me.id, kind, start, end }, names.member, names.vehicle) : null;
  // issue 165-B 強制險在用車那天已過期：提示但不擋
  const lapse = vehicleId && kind === 'Use' ? lapseHint(sync, vehicleId, isIsoDate(date) && date > today ? date : today) : null;
  const save = () => {
    if (!me) return;
    const m = mutations.saveBooking(sync, editing, { vehicleId, kind, start, end, note }, me.id, names, (n) => sealPrivate({ note: n }));
    if (typeof m === 'string') return setError(m);
    mutate(m);
    const id = m.ids!.id;
    onDone(kind === 'Block' ? `已設定保養停用 ${formatSlot({ start, end })}` : editing ? `已改成 ${formatSlot({ start, end })}` : `已預約「${names.vehicle(vehicleId)}」${formatSlot({ start, end })}`, editing ? undefined : mutations.cancelBooking(id));
    onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={kind === 'Block' ? '保養停用' : editing ? '改預約時間' : '預約用車'} testID="booking-sheet" footer={<Button label={kind === 'Block' ? '設定停用' : '預約'} block onPress={save} testID="booking-save" />}>
      {list.length > 1 && !editing ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {list.map((v) => <Chip key={v.id} role="radio" label={v.name} selected={vehicleId === v.id} onPress={() => { setVehicleId(v.id); setError(undefined); }} testID={`booking-vehicle-${v.name}`} />)}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 3 }}><DateField label="日期" value={date} onChange={(v) => { setDate(v); setError(undefined); }} quick={false} testID="booking-date" /></View>
        <View style={{ flex: 2 }}><FormField label="開始" value={time} onChangeText={(v) => { setTime(v.replace(/[^\d:]/g, '').slice(0, 5)); setError(undefined); }} placeholder="HH:MM" maxLength={5} testID="booking-time" /></View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {DURATION_PRESETS.map((p) => <Chip key={p.key} role="radio" label={p.label} selected={preset === p.key} onPress={() => choose(p.key)} testID={`booking-dur-${p.key}`} />)}
      </View>
      <FormField label="結束" value={end.replace('T', ' ')} onChangeText={(v) => { setPreset(''); setEnd(v.replace(' ', 'T')); setError(undefined); }} placeholder="YYYY-MM-DD HH:MM" maxLength={16} testID="booking-end" />
      {live ? (
        <View style={{ gap: t.space[2] }} testID="booking-conflict">
          <Notice text={live.error} />
          {live.suggestion ? <Chip icon="forward" label={`改成 ${formatSlot(live.suggestion)}`} onPress={() => { setDate(live.suggestion!.start.slice(0, 10)); setTime(live.suggestion!.start.slice(11, 16)); setPreset(''); setEnd(live.suggestion!.end); }} testID="booking-suggest" /> : null}
        </View>
      ) : error ? <Notice text={error} /> : null}
      {lapse ? <Notice text={lapse} testID="booking-lapse" /> : null}
      {kind === 'Use' ? <FormField label="備註（選填，只有你看得到）" value={note} onChangeText={setNote} placeholder="家人只會看到誰、哪個時段" testID="booking-note" /> : null}
      <Text style={[t.type.caption, { color: t.c.muted }]}>預約人：{names.member(editing?.memberId ?? me?.id ?? '')}・狀態依時間自動判斷，不需要取車還車</Text>
    </BottomSheet>
  );
}
