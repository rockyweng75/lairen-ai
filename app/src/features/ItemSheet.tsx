import { conversionPreview, DOCUMENT_LABEL, REQUIRED_DOCUMENTS, toBase, validateConversions, type DocumentType } from '@home/shared';
import { useEffect, useState } from 'react';
import { Image, Pressable, Switch, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, DateField, FormField, isIsoDate, SegmentedControl } from '../components';
import { ItemRow } from '../data/inventory';
import { mutations } from '../data/mutations';
import { PickedPhoto, pickPhoto } from '../data/pickPhoto';
import { savePhoto } from '../data/photos';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { LocationPicker } from './LocationPicker';
import { Icon } from '../components/Icon';
import { ItemIconPicker } from './ItemIconPicker';

type Kind = 'Consumable' | 'Asset';
interface ConvDraft { unitName: string; factor: string }

/** 新增／編輯物品面板；類型建立後不可更改 */
export function ItemSheet({ visible, onClose, editing, onSaved }: { visible: boolean; onClose: () => void; editing?: ItemRow | null; onSaved: (msg: string) => void }) {
  const t = useTheme();
  const { mutate } = useSession();
  const [kind, setKind] = useState<Kind>('Consumable');
  const [name, setName] = useState('');
  const [baseUnit, setBaseUnit] = useState('個');
  const [convs, setConvs] = useState<ConvDraft[]>([]);
  const [safety, setSafety] = useState('');
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [tags, setTags] = useState('');
  const [qty, setQty] = useState('');
  const [qtyUnit, setQtyUnit] = useState('個');
  const [expiry, setExpiry] = useState('');
  const [serial, setSerial] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [warranty, setWarranty] = useState('');
  const [photos, setPhotos] = useState<Partial<Record<DocumentType, PickedPhoto>>>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [icon, setIcon] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setErrors({});
    setPhotos({});
    setQty('');
    setExpiry('');
    if (editing) {
      setKind(editing.trackingType);
      setName(editing.name);
      setBaseUnit(editing.baseUnit);
      setConvs(editing.conversions.map((c) => ({ unitName: c.unitName, factor: String(c.factorToBase) })));
      setSafety(editing.safetyStock != null ? String(editing.safetyStock) : '');
      setTrackExpiry(editing.trackExpiry);
      setLocationId(editing.defaultLocationId);
      setTags(editing.tags.join(' '));
      setIcon(editing.icon ?? null);
    } else {
      setKind('Consumable');
      setName('');
      setBaseUnit('個');
      setQtyUnit('個');
      setConvs([]);
      setSafety('');
      setTrackExpiry(false);
      setLocationId(null);
      setTags('');
      setIcon(null);
      setSerial('');
      setPurchaseDate('');
      setWarranty('');
    }
  }, [visible, editing]);

  const conversions = convs.filter((c) => c.unitName.trim()).map((c) => ({ unitName: c.unitName.trim(), factorToBase: Number(c.factor) }));
  const preview = validateConversions(baseUnit.trim() || '個', conversions) ? [] : conversionPreview(baseUnit.trim(), conversions);
  const units = [baseUnit.trim() || '個', ...conversions.map((c) => c.unitName)];
  const tagList = tags.split(/[\s,，#]+/).map((s) => s.trim()).filter(Boolean).slice(0, 10);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = '請輸入物品名稱';
    if (kind === 'Consumable') {
      if (!baseUnit.trim()) e.baseUnit = '請輸入最小單位';
      const ce = validateConversions(baseUnit.trim(), conversions);
      if (ce) e.conversions = ce;
      if (safety && !(Number(safety) >= 0)) e.safety = '請輸入數字';
      if (qty && !(Number(qty) > 0)) e.qty = '數量需大於 0';
      if (expiry && !isIsoDate(expiry)) e.expiry = '請輸入正確的日期';
    } else {
      if (purchaseDate && !isIsoDate(purchaseDate)) e.purchaseDate = '請輸入正確的日期';
      if (warranty && !isIsoDate(warranty)) e.warranty = '請輸入正確的日期';
    }
    setErrors(e);
    if (Object.keys(e).length) return;

    if (editing) {
      mutate(
        mutations.updateItem(editing, {
          name: name.trim(), tags: tagList, defaultLocationId: locationId, icon,
          ...(kind === 'Consumable' ? { baseUnit: baseUnit.trim(), conversions, safetyStock: safety ? Number(safety) : null, trackExpiry } : {}),
        }),
      );
      onSaved(`已更新「${name.trim()}」`);
      return onClose();
    }
    if (kind === 'Consumable') {
      const initial = qty ? { quantity: Number(qty), unit: units.includes(qtyUnit) ? qtyUnit : units[0], expiryDate: trackExpiry && expiry ? expiry : null, locationId } : undefined;
      mutate(mutations.createConsumable({ name: name.trim(), baseUnit: baseUnit.trim(), conversions, safetyStock: safety ? Number(safety) : null, trackExpiry, defaultLocationId: locationId, icon, tags: tagList, initial }));
      const base = initial ? toBase(initial.quantity, baseUnit.trim(), conversions, initial.unit) : 0;
      onSaved(initial ? `已新增「${name.trim()}」・庫存 ${base} ${baseUnit.trim()}${trackExpiry && !expiry ? '・效期待補' : ''}` : `已新增「${name.trim()}」`);
      return onClose();
    }
    const m = mutations.createAsset({ name: name.trim(), tags: tagList, icon, locationId, serialNumber: serial.trim() || null, purchaseDate: purchaseDate || null, warrantyUntil: warranty || null });
    mutate(m);
    const picked = Object.entries(photos) as Array<[DocumentType, PickedPhoto]>;
    setBusy(true);
    let saved = 0;
    for (const [type, p] of picked) {
      try {
        const ph = await savePhoto(p.uri);
        mutate(mutations.addDocument(m.assetId, { type, photo: ph.hash, mimeType: ph.mimeType }));
        saved += 1;
      } catch {
        /* 單張失敗不影響其他 */
      }
    }
    setBusy(false);
    onSaved(picked.length ? `已新增「${name.trim()}」・憑證 ${saved}/3` : `已新增「${name.trim()}」`);
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={editing ? `編輯「${editing.name}」` : '新增物品'}
      footer={<Button label={editing ? '儲存' : kind === 'Asset' ? '新增設備' : qty ? `新增並入庫 ${qty} ${qtyUnit}` : '新增物品'} block loading={busy} onPress={save} testID="item-save" />}
      testID="item-sheet"
    >
      {editing ? (
        <Text style={[t.type.caption, { color: t.c.muted }]}>類型：{editing.trackingType === 'Asset' ? '設備' : '耗材'}（建立後不可更改）</Text>
      ) : (
        <SegmentedControl value={kind} onChange={setKind} options={[{ value: 'Consumable', label: '耗材' }, { value: 'Asset', label: '設備' }]} testID="item-kind" />
      )}
      <FormField label="名稱" value={name} onChangeText={setName} placeholder={kind === 'Asset' ? '例：客廳冷氣' : '例：衛生紙'} error={errors.name} testID="item-name" />
      <ItemIconPicker name={name} tags={tagList} kind={editing?.trackingType ?? kind} value={icon} onChange={setIcon} />

      {kind === 'Consumable' ? (
        <>
          <View style={{ flexDirection: 'row', gap: t.space[3] }}>
            <View style={{ flex: 1 }}>
              <FormField label="最小單位" value={baseUnit} onChangeText={(v) => { setBaseUnit(v); setQtyUnit(v); }} maxLength={6} error={errors.baseUnit} testID="item-unit" />
            </View>
            <View style={{ flex: 1 }}>
              <FormField label="安全存量" value={safety} onChangeText={setSafety} keyboardType="numeric" placeholder="低於時提醒" error={errors.safety} testID="item-safety" />
            </View>
          </View>
          <View style={{ gap: t.space[2] }}>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>單位換算（選填）</Text>
            {convs.map((c, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.body, { color: t.c.ink2 }]}>1</Text>
                <View style={{ flex: 1 }}>
                  <FormField label="" value={c.unitName} onChangeText={(v) => setConvs((x) => x.map((y, j) => (j === i ? { ...y, unitName: v } : y)))} placeholder="例：串" maxLength={6} testID={`conv-unit-${i}`} />
                </View>
                <Text style={[t.type.body, { color: t.c.ink2 }]}>=</Text>
                <View style={{ flex: 1 }}>
                  <FormField label="" value={c.factor} onChangeText={(v) => setConvs((x) => x.map((y, j) => (j === i ? { ...y, factor: v } : y)))} keyboardType="numeric" placeholder="12" testID={`conv-factor-${i}`} />
                </View>
                <Text style={[t.type.body, { color: t.c.ink2 }]}>{baseUnit || '個'}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="移除換算" hitSlop={8} onPress={() => setConvs((x) => x.filter((_, j) => j !== i))}>
                  <Icon name="close" size={20} color={t.c.muted} />
                </Pressable>
              </View>
            ))}
            {errors.conversions ? <Text style={[t.type.caption, { color: t.c.danger }]}>{errors.conversions}</Text> : null}
            {preview.map((p) => <Text key={p} testID="conv-preview" style={[t.type.caption, { color: t.accent }]}>{p}</Text>)}
            {convs.length < 3 ? <Button icon="add" label="加一種單位" variant="outline" size="sm" onPress={() => setConvs((x) => [...x, { unitName: '', factor: '' }])} testID="conv-add" style={{ alignSelf: 'flex-start' }} /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>追蹤效期</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>食品建議開啟；可不填，之後再補</Text>
            </View>
            <Switch value={trackExpiry} onValueChange={setTrackExpiry} trackColor={{ true: t.accent, false: t.c.fieldBorder }} testID="item-track-expiry" accessibilityLabel="追蹤效期" />
          </View>
        </>
      ) : null}

      <LocationPicker label={kind === 'Asset' ? '放在哪裡' : '預設位置'} value={locationId} onChange={setLocationId} testID="item-location" />
      <FormField label="標籤（以空白分隔）" value={tags} onChangeText={setTags} placeholder="例：日用品 大量採購" testID="item-tags" />

      {!editing && kind === 'Consumable' ? (
        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>目前庫存（選填）</Text>
          <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'flex-start' }}>
            <View style={{ width: 100 }}>
              <FormField label="" value={qty} onChangeText={setQty} keyboardType="numeric" placeholder="數量" error={errors.qty} testID="item-qty" />
            </View>
            <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2], paddingTop: 6 }}>
              {units.map((u) => <Chip key={u} role="radio" label={u} selected={qtyUnit === u} onPress={() => setQtyUnit(u)} testID={`item-qty-unit-${u}`} />)}
            </View>
          </View>
          {qty && Number(qty) > 0 && qtyUnit !== units[0] ? (
            <Text style={[t.type.caption, { color: t.accent }]}>= {toBase(Number(qty), units[0], conversions, qtyUnit) ?? '?'} {units[0]}</Text>
          ) : null}
          {trackExpiry && qty ? <DateField label="有效期限（可不填）" value={expiry} onChange={setExpiry} error={errors.expiry} hint="不填會列入首頁「效期待補」" testID="item-expiry" /> : null}
        </View>
      ) : null}

      {!editing && kind === 'Asset' ? (
        <>
          <FormField label="序號（選填）" value={serial} onChangeText={setSerial} testID="asset-serial" />
          <DateField label="購買日期" value={purchaseDate} onChange={setPurchaseDate} error={errors.purchaseDate} quick={false} testID="asset-purchase" />
          <DateField label="保固到期" value={warranty} onChange={setWarranty} error={errors.warranty} hint="到期前 30 天會提醒" testID="asset-warranty" />
          <Text style={[t.type.label, { color: t.c.ink2 }]}>保固憑證・{Object.keys(photos).length}/3</Text>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            {REQUIRED_DOCUMENTS.map((d) => (
              <View key={d} style={{ flex: 1, gap: 4 }}>
                <PhotoSlot label={DOCUMENT_LABEL[d]} photo={photos[d]} testID={`new-doc-${d}`} onPick={async () => {
                  const p = await pickPhoto('camera');
                  if (p) setPhotos((x) => ({ ...x, [d]: p }));
                }} />
                <PhotoLibraryLink label={DOCUMENT_LABEL[d]} testID={`new-doc-${d}-library`} onPress={async () => {
                  const p = await pickPhoto('library');
                  if (p) setPhotos((x) => ({ ...x, [d]: p }));
                }} />
              </View>
            ))}
          </View>
        </>
      ) : null}
    </BottomSheet>
  );
}

/** 拍照格子下方的「從相簿選擇」（#79：保固書、發票、收據常是已經拍好的照片；Android 13 以上走系統相片挑選器，不需要權限） */
export function PhotoLibraryLink({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`從相簿選擇${label}`} disabled={disabled} onPress={onPress} hitSlop={6} testID={testID} style={{ minHeight: 24, justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}>
      <Text style={[t.type.micro, { color: t.accent, textAlign: 'center' }]}>從相簿選擇</Text>
    </Pressable>
  );
}

export function PhotoSlot({ label, photo, uri, onPick, disabled, testID }: { label: string; photo?: PickedPhoto; uri?: string; onPick: () => void; disabled?: boolean; testID?: string }) {
  const t = useTheme();
  const src = photo?.uri ?? uri;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={src ? `${label}（已拍）` : `拍${label}`}
      disabled={disabled}
      onPress={onPick}
      testID={testID}
      style={{ flex: 1, aspectRatio: 1, borderRadius: t.radius.md, borderWidth: 1, borderStyle: src ? 'solid' : 'dashed', borderColor: src ? t.c.border : t.c.fieldBorder, backgroundColor: t.c.surfaceSubtle, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}
    >
      {src ? <Image source={{ uri: src }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover" /> : <Icon name="camera" size={24} color={t.c.muted} />}
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: src ? t.c.scrim : 'transparent', paddingVertical: 2 }}>
        <Text style={[t.type.micro, { color: src ? t.c.onAccent : t.c.muted, textAlign: 'center' }]}>{label}</Text>
      </View>
    </Pressable>
  );
}
