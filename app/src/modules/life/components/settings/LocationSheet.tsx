import { COUNTIES, districtId, districtsOf, type LifeLocation } from '@home/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, Notice } from '../../../../components';
import { useTheme } from '../../../../theme';

const uid = () => Math.random().toString(36).slice(2, 10);

/** 新增／編輯天氣地點：只選到鄉鎮區，不用 GPS */
export function LocationSheet({ value, onClose, onSave }: { value: LifeLocation | 'new' | null; onClose: () => void; onSave: (l: LifeLocation) => void }) {
  const t = useTheme();
  const editing = value && value !== 'new' ? value : null;
  const [label, setLabel] = useState('');
  const [county, setCounty] = useState<string | null>(null);
  const [district, setDistrict] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<typeof value>(null);
  if (value !== shown) {
    setShown(value);
    setLabel(editing?.label ?? '');
    const c = editing ? COUNTIES.find((x) => editing.district.startsWith(x)) ?? null : null;
    setCounty(c);
    setDistrict(editing?.district ?? null);
    setError(null);
  }
  return (
    <BottomSheet visible={!!value} onClose={onClose} title={editing ? '編輯地點' : '新增地點'} testID="loc-sheet"
      footer={<Button label="儲存" block onPress={() => {
        if (!label.trim()) { setError('請填名稱，例：家、公司'); return; }
        if (!district) { setError('請選擇鄉鎮區'); return; }
        onSave({ id: editing?.id ?? uid(), label: label.trim(), district });
      }} testID="loc-save" />}>
      <FormField label="名稱" value={label} onChangeText={setLabel} placeholder="例：家、公司、爸媽家" testID="loc-label" />
      <Text style={[t.type.label, { color: t.c.muted }]}>縣市</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {COUNTIES.map((c) => <Chip key={c} role="radio" label={c} selected={county === c} onPress={() => { setCounty(c); setDistrict(null); }} testID={`county-${c}`} />)}
      </View>
      {county ? (
        <>
          <Text style={[t.type.label, { color: t.c.muted }]}>鄉鎮區</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {districtsOf(county).map((d) => <Chip key={districtId(d)} role="radio" label={d.name} selected={district === districtId(d)} onPress={() => setDistrict(districtId(d))} testID={`district-${d.name}`} />)}
          </View>
        </>
      ) : null}
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
