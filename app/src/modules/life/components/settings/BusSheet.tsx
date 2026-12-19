import { BUS_CITIES, type LifeBus } from '@home/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, Notice } from '../../../../components';
import { useTheme } from '../../../../theme';

const uid = () => Math.random().toString(36).slice(2, 10);

/** 新增公車站牌：縣市＋站位代碼（StationID） */
export function BusSheet({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (b: LifeBus) => void }) {
  const t = useTheme();
  const [city, setCity] = useState<string>('Taipei');
  const [stationId, setStationId] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="新增公車站牌" testID="bus-sheet"
      footer={<Button label="儲存" block onPress={() => {
        if (!name.trim() || !stationId.trim()) { setError('請填站牌名稱與站位代碼'); return; }
        onSave({ id: uid(), city, stationId: stationId.trim(), name: name.trim() });
        setStationId(''); setName(''); setError(null);
      }} testID="bus-save" />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {BUS_CITIES.map((c) => <Chip key={c.id} role="radio" label={c.name} selected={city === c.id} onPress={() => setCity(c.id)} />)}
      </View>
      <FormField label="站牌名稱" value={name} onChangeText={setName} placeholder="例：和平復興路口" testID="bus-name" />
      <FormField label="站位代碼（StationID）" value={stationId} onChangeText={setStationId} autoCapitalize="none" hint="可在 TDX 公車站位資料查到；一個站位包含經過的所有路線" testID="bus-station" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>即時到站需要 TDX 金鑰；沒填時只存站牌。</Text>
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
