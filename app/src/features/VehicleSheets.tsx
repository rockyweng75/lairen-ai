import { estimateFuelCost, FUEL_LABEL, oilHistory, oilView, type FuelKey, type OilPrice } from '@home/shared';
import { energyType, energyUnit, NEEDS_ODOMETER, addMonths, autoInspectionStep, inspectionMonthEnd, presetsFor, RECORD_LABEL, todayTaipei, VEHICLE_KIND_LABEL, type RecordType, type VehicleKind } from '@home/shared';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, DateField, formatMonth, FormField, Icon, isIsoDate, SegmentedControl } from '../components';
import { lifeFetcher, loadLifeSettings } from '../data/life';
import { isModuleOn } from '../data/modules';
import { mutations } from '../data/mutations';
import { loadPhoto, savePhoto } from '../data/photos';
import { useSession } from '../data/session';
import type { VehicleRecordRow, VehicleRow } from '../data/vehicle';
import { useTheme } from '../theme';
import { ReceiptPhotoField } from './ReceiptPhoto';

const num = (v: string) => (v.trim() === '' ? null : Number(v));

const stepText = (n: number) => (n === 6 ? '每半年' : n === 12 ? '每年' : `每 ${n} 個月`);
/** 驗車週期說明：智慧判讀依車種與出廠年說明目前與之後的週期 */
function inspectionHint(kind: VehicleKind, year: number | null, every: number | null, due: string, today: string): string {
  if (every === 0) return '驗完不再提醒，下次要自己設定月份';
  if (every) return `驗完自動排${stepText(every)}後的同月並提醒`;
  if (!year) return '智慧判讀：預設每年；填出廠年會依車齡自動調整（滿 10 年汽車每半年）';
  const at = due || inspectionMonthEnd(today);
  const step = autoInspectionStep(kind, year, at);
  if (Number(at.slice(0, 4)) - year < 5) return `智慧判讀：出廠未滿 5 年免驗車，${year + 5} 年起${kind === 'Motorcycle' ? '每年排氣定檢' : '每年驗車'}`;
  const later = kind !== 'Motorcycle' && step === 12 ? `，${year + 10} 年起每半年` : '';
  return `智慧判讀：依車齡目前${stepText(step)}${later}，驗完自動排下一次`;
}

/** 驗車月份：只選年月，存成月底 */
function MonthField({ value, onChange, today }: { value: string; onChange: (v: string) => void; today: string }) {
  const t = useTheme();
  const shift = (n: number) => onChange(inspectionMonthEnd(addMonths(`${(value || today).slice(0, 7)}-01`, n)));
  const arrow = (icon: 'back' | 'forward', n: number, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => shift(n)} testID={`vehicle-insp-${icon === 'back' ? 'prev' : 'next'}`} style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.md, backgroundColor: t.c.surfaceSubtle, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={20} color={t.c.ink} />
    </Pressable>
  );
  return (
    <View style={{ gap: t.space[1] }}>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>下次驗車月份（選填）</Text>
      {value ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          {arrow('back', -1, '上個月')}
          <Text testID="vehicle-insp-month" style={[t.type.bodyStrong, { color: t.c.ink, minWidth: 110, textAlign: 'center' }]}>{formatMonth(value)}</Text>
          {arrow('forward', 1, '下個月')}
          <Button label="清除" variant="outline" size="sm" onPress={() => onChange('')} testID="vehicle-insp-clear" />
        </View>
      ) : (
        <Button label="選擇月份" variant="secondary" size="sm" icon="calendar" onPress={() => onChange(inspectionMonthEnd(today))} testID="vehicle-insp-set" />
      )}
    </View>
  );
}

/** 新增／編輯車輛：共用車才出現在「調配」；新車依車種勾選建議的保養項目 */
export function VehicleSheet({ visible, editing, onClose, onSaved }: { visible: boolean; editing: VehicleRow | null; onClose: () => void; onSaved: (msg: string, id?: string) => void }) {
  const t = useTheme();
  const { mutate } = useSession();
  const today = todayTaipei();
  const blank = { name: '', model: '', year: '', plate: '', kind: 'Gasoline' as VehicleKind, odometer: '', shared: true, inspectionDue: '', inspectionEvery: null as number | null, warrantyUntil: '', warrantyKm: '', extWarrantyUntil: '', extWarrantyKm: '', displacement: '', business: false };
  const [f, setF] = useState(blank);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    setF(editing ? {
      name: editing.name, model: editing.model ?? '', year: editing.year ? String(editing.year) : '', plate: editing.plate ?? '', kind: editing.kind, odometer: String(editing.odometer), shared: !!editing.shared,
      inspectionDue: editing.inspectionDue ?? '', inspectionEvery: editing.inspectionEveryMonths ?? null, warrantyUntil: editing.warrantyUntil ?? '', warrantyKm: editing.warrantyKm ? String(editing.warrantyKm) : '', extWarrantyUntil: editing.extWarrantyUntil ?? '', extWarrantyKm: editing.extWarrantyKm ? String(editing.extWarrantyKm) : '',
      displacement: editing.displacement ? String(editing.displacement) : '', business: editing.use === 'business',
    } : blank);
    setPicked(new Set(presetsFor('Gasoline').slice(0, 3).map((p) => p.key)));
  }, [visible, editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const presets = presetsFor(f.kind);
  const save = () => {
    for (const d of [f.inspectionDue, f.warrantyUntil, f.extWarrantyUntil]) if (d && !isIsoDate(d)) return setError('日期格式不正確');
    const m = mutations.saveVehicle(editing, {
      name: f.name, model: f.model.trim(), year: num(f.year), plate: f.plate, kind: f.kind, odometer: Number(f.odometer) || 0, shared: f.shared,
      inspectionDue: f.inspectionDue || null, inspectionEveryMonths: f.inspectionEvery, warrantyUntil: f.warrantyUntil || null, warrantyKm: num(f.warrantyKm), extWarrantyUntil: f.extWarrantyUntil || null, extWarrantyKm: num(f.extWarrantyKm),
      displacement: f.kind === 'EV' ? null : num(f.displacement), use: f.business ? 'business' : 'private',
    }, today, editing ? [] : presets.filter((p) => picked.has(p.key)));
    if (typeof m === 'string') return setError(m);
    mutate(m);
    onSaved(editing ? '已更新車輛' : `已新增「${f.name.trim()}」`, m.ids?.id);
    onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={editing ? '編輯車輛' : '新增車輛'} testID="vehicle-sheet" footer={<Button label="儲存" block onPress={save} testID="vehicle-save" />}>
      <FormField label="名稱" value={f.name} onChangeText={(v) => set({ name: v })} placeholder="例：家用車、電動機車" error={error} testID="vehicle-name" />
      <SegmentedControl value={f.kind} onChange={(v) => { set({ kind: v }); if (!editing) setPicked(new Set(presetsFor(v).slice(0, 3).map((p) => p.key))); }} options={(['Gasoline', 'Hybrid', 'EV', 'Motorcycle'] as const).map((k) => ({ value: k, label: VEHICLE_KIND_LABEL[k] }))} testID="vehicle-kind" />
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="車牌" value={f.plate} onChangeText={(v) => set({ plate: v })} autoCapitalize="characters" placeholder="ABC-1234" /></View>
        <View style={{ flex: 1 }}><FormField label="目前里程（km）" value={f.odometer} onChangeText={(v) => set({ odometer: v.replace(/\D/g, '') })} keyboardType="number-pad" editable={!editing} hint={editing ? '請用「快速里程」' : undefined} testID="vehicle-odometer" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="車型" value={f.model} onChangeText={(v) => set({ model: v })} placeholder="例：Altis" /></View>
        <View style={{ flex: 1 }}><FormField label="出廠年" value={f.year} onChangeText={(v) => set({ year: v.replace(/\D/g, '').slice(0, 4) })} keyboardType="number-pad" /></View>
      </View>
      {f.kind !== 'EV' ? (
        <View style={{ flexDirection: 'row', gap: t.space[3], alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><FormField label="排氣量 cc（選填）" value={f.displacement} onChangeText={(v) => set({ displacement: v.replace(/\D/g, '').slice(0, 5) })} keyboardType="number-pad" placeholder="例：1798" hint="估算牌照稅、燃料費" testID="vehicle-cc" /></View>
          <View style={{ flex: 1, flexDirection: 'row', gap: t.space[2], paddingBottom: t.space[1] }}>
            <Chip role="radio" label="自用" selected={!f.business} onPress={() => set({ business: false })} />
            <Chip role="radio" label="營業用" selected={f.business} onPress={() => set({ business: true })} />
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
        <View style={{ flex: 1 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>家裡共用的車</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>開啟後家人可以在「調配」預約用車</Text>
        </View>
        <Switch value={f.shared} onValueChange={(v) => set({ shared: v })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="家裡共用的車" testID="vehicle-shared" />
      </View>
      {!editing ? (
        <>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>保養項目（依車種建議，之後可改）</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {presets.map((p) => <Chip key={p.key} label={p.name} selected={picked.has(p.key)} onPress={() => setPicked((x) => { const n = new Set(x); n.has(p.key) ? n.delete(p.key) : n.add(p.key); return n; })} testID={`vehicle-preset-${p.key}`} />)}
          </View>
        </>
      ) : null}
      <MonthField value={f.inspectionDue} onChange={(v) => set({ inspectionDue: v })} today={today} />
      <View style={{ gap: t.space[1] }}>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>驗車週期</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {([[null, '智慧判讀'], [12, '每年'], [6, '每半年'], [0, '不重複']] as const).map(([n, label]) => <Chip key={label} role="radio" label={label} selected={f.inspectionEvery === n} onPress={() => set({ inspectionEvery: n })} testID={`vehicle-insp-${n ?? 'auto'}`} />)}
        </View>
        <Text style={[t.type.caption, { color: t.c.muted }]}>{inspectionHint(f.kind, num(f.year), f.inspectionEvery, f.inspectionDue, today)}</Text>
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>保固（選填，到期日與里程先到為準）</Text>
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 3 }}><DateField label="原廠保固到期" value={f.warrantyUntil} onChange={(v) => set({ warrantyUntil: v })} quick={false} /></View>
        <View style={{ flex: 2 }}><FormField label="里程上限" value={f.warrantyKm} onChangeText={(v) => set({ warrantyKm: v.replace(/\D/g, '') })} keyboardType="number-pad" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 3 }}><DateField label="延長保固到期" value={f.extWarrantyUntil} onChange={(v) => set({ extWarrantyUntil: v })} quick={false} /></View>
        <View style={{ flex: 2 }}><FormField label="里程上限" value={f.extWarrantyKm} onChangeText={(v) => set({ extWarrantyKm: v.replace(/\D/g, '') })} keyboardType="number-pad" /></View>
      </View>
    </BottomSheet>
  );
}

/** 新增／編輯紀錄：同步記入家計簿「交通」 */
export function RecordSheet({ visible, vehicle, type, editing, onClose, onSaved }: { visible: boolean; vehicle: VehicleRow | null; type: RecordType; editing: VehicleRecordRow | null; onClose: () => void; onSaved: (msg: string, undo?: () => void) => void }) {
  const t = useTheme();
  const { mutate, me, sync } = useSession();
  const [f, setF] = useState({ type, date: todayTaipei(), odometer: '', amount: '', liters: '', fullTank: true, note: '', isRegularService: false });
  // 生活資訊（#46）油價：加油可帶入當週牌價估算金額（按了才帶入，儲存前可改）
  const lifeOn = isModuleOn(sync, 'life');
  const [oil, setOil] = useState<{ hist: OilPrice[]; fuel: FuelKey } | null>(null);
  useEffect(() => {
    if (!visible || !lifeOn) return;
    void Promise.all([oilHistory(lifeFetcher), loadLifeSettings()]).then(([hist, st]) => setOil({ hist, fuel: vehicle?.kind === 'Motorcycle' ? '92' : st.fuel ?? '95' })).catch(() => setOil(null));
  }, [visible, lifeOn, vehicle?.kind]);
  const [error, setError] = useState<string>();
  // 收據照片（#79）：雜湊寫進紀錄，照片本身在裝置的照片快取
  const [photo, setPhoto] = useState<{ hash: string | null; uri?: string }>({ hash: null });
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    setPhoto({ hash: editing?.photo ?? null });
    if (editing?.photo) void loadPhoto(editing.photo).then((u) => u && setPhoto((x) => (x.hash === editing.photo ? { ...x, uri: u } : x)));
    setF(editing
      ? { type: editing.type, date: editing.date, odometer: editing.odometer != null ? String(editing.odometer) : '', amount: String(editing.amount), liters: editing.liters != null ? String(editing.liters) : '', fullTank: editing.fullTank, note: editing.note, isRegularService: editing.isRegularService }
      : { type, date: todayTaipei(), odometer: '', amount: '', liters: '', fullTank: true, note: '', isRegularService: false });
  }, [visible, editing, type]);
  if (!vehicle) return null;
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const energy = f.type === 'Fuel' || f.type === 'Charge';
  const unit = energyUnit(vehicle.kind);
  const types: RecordType[] = [energyType(vehicle.kind), 'Service', 'Repair', 'Parking', 'Tax', 'Insurance'];
  const save = () => {
    if (!isIsoDate(f.date)) return setError('日期格式不正確');
    const fields = { date: f.date, odometer: num(f.odometer), amount: Number(f.amount) || 0, liters: energy ? num(f.liters) : null, fullTank: energy ? f.fullTank : false, note: f.note, isRegularService: f.isRegularService, photo: energy ? undefined : photo.hash };
    if (editing) {
      const m = mutations.updateRecord(vehicle, editing, fields);
      if (typeof m === 'string') return setError(m);
      mutate(m);
      onSaved('已更新紀錄（家計簿同步更新）');
    } else {
      const m = mutations.addRecord(vehicle, { ...fields, type: f.type }, me?.id ?? null);
      if (typeof m === 'string') return setError(m);
      mutate(m);
      const label = RECORD_LABEL[f.type];
      onSaved(`已記錄${label}，並記入家計簿「交通」`, () => {
        const ids = m.ids!;
        mutate({ label: '復原', ops: [{ entity: 'vehicleRecord', entityId: ids.id, kind: 'delete' }, { entity: 'ledgerEntry', entityId: ids.entryId, kind: 'delete' }] });
      });
    }
    onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={editing ? `編輯${RECORD_LABEL[f.type]}` : `記錄・${vehicle.name}`} testID="record-sheet" footer={<Button label="儲存" block onPress={save} testID="record-save" />}>
      {!editing ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {types.map((k) => <Chip key={k} role="radio" label={RECORD_LABEL[k]} selected={f.type === k} onPress={() => set({ type: k })} testID={`record-type-${k}`} />)}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: t.space[3] }}>
        <View style={{ flex: 1 }}><FormField label="金額" value={f.amount} onChangeText={(v) => set({ amount: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder="NT$" error={error} testID="record-amount" /></View>
        <View style={{ flex: 1 }}><DateField label="日期" value={f.date} onChange={(v) => set({ date: v })} testID="record-date" /></View>
      </View>
      <FormField label={NEEDS_ODOMETER.includes(f.type) ? '里程（km）' : '里程（選填）'} value={f.odometer} onChangeText={(v) => set({ odometer: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder={`目前 ${vehicle.odometer.toLocaleString('en-US')}`} testID="record-odometer" />
      {energy ? (
        <View style={{ flexDirection: 'row', gap: t.space[3], alignItems: 'center' }}>
          <View style={{ flex: 1 }}><FormField label={`${unit.amount}`} value={f.liters} onChangeText={(v) => set({ liters: v.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" testID="record-liters" /></View>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Switch value={f.fullTank} onValueChange={(v) => set({ fullTank: v })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel={vehicle.kind === 'EV' ? '充飽' : '加滿'} testID="record-full" />
            <Text style={[t.type.control, { color: t.c.ink }]}>{vehicle.kind === 'EV' ? '充飽' : '加滿'}</Text>
          </View>
        </View>
      ) : null}
      {f.type === 'Fuel' && oil && Number(f.liters) > 0 ? (() => {
        const est = estimateFuelCost(oilView(oil.hist, f.date), oil.fuel, Number(f.liters), f.date);
        return est ? <Chip icon="fuel" label={`依當週牌價估算 $${est}（${FUEL_LABEL[oil.fuel]}）`} onPress={() => set({ amount: String(est) })} testID="record-oil-estimate" /> : null;
      })() : null}
      <FormField label="備註" value={f.note} onChangeText={(v) => set({ note: v })} placeholder={energy ? '例：95 無鉛' : '例：換機油、輪胎'} />
      {energy ? <Text style={[t.type.caption, { color: t.c.muted }]}>油耗只用「加滿到加滿」計算，沒加滿的量會併入下一次。</Text> : (
        <ReceiptPhotoField label="收據" uri={photo.uri} testID="record-receipt" onPicked={async (uri) => {
          try {
            const ph = await savePhoto(uri);
            setPhoto({ hash: ph.hash, uri });
          } catch {
            setError('照片儲存失敗，請再試一次');
          }
        }} />
      )}
    </BottomSheet>
  );
}
