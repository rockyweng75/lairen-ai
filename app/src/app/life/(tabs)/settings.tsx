import {
  BUS_CITIES, COUNTIES, LIFE_UNSUPPORTED, districtsOf, districtId, fetchCwaAlerts, FUEL_KEYS, FUEL_LABEL, LIFE_CHECKED_AT, LIFE_SOURCES, stationName, stationsOf, testTdxKeys,
  type FuelKey, type LifeBus, type LifeLocation, type LifeRail, type LifeSettings, type LifeSourceId, type RailKind,
} from '@home/shared';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, Button, Chip, FormField, ModuleHeader, Notice, Section, SegmentedControl, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { useLife } from '../../../features/useLife';
import { lifeFetcher, saveLifeKeys, saveLifeSettings } from '../../../data/life';
import { useTheme } from '../../../theme';

const uid = () => Math.random().toString(36).slice(2, 10);
const USAGE_SOURCES: LifeSourceId[] = ['weather', 'airQuality', 'tdxTimetable', 'tdxBus', 'oil', 'cwaAlert', 'suspension', 'recall', 'invoice', 'calendar'];

/**
 * 生活資訊・設定：天氣地點（只到鄉鎮區、可多個）、常用站牌與路線、常用油品、選用金鑰（TDX、氣象署）與測試連線、
 * 今天已用請求次數、資料來源與授權。全部只存在這台裝置。
 */
export default function LifeSettingsScreen() {
  const t = useTheme();
  const toast = useToast();
  const life = useLife();
  const s = life.settings;
  const [locSheet, setLocSheet] = useState<LifeLocation | 'new' | null>(null);
  const [railSheet, setRailSheet] = useState(false);
  const [busSheet, setBusSheet] = useState(false);
  const [tdxId, setTdxId] = useState<string | null>(null);
  const [tdxSecret, setTdxSecret] = useState('');
  const [cwa, setCwa] = useState<string | null>(null);
  const [keyMsg, setKeyMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [testing, setTesting] = useState(false);

  if (!s) return <SafeAreaView style={{ flex: 1, backgroundColor: t.c.lifeBg }} />;
  const save = async (next: LifeSettings, message?: string, undo?: LifeSettings) => {
    await saveLifeSettings(next);
    if (message) toast.show({ message, onUndo: undo ? async () => { await saveLifeSettings(undo); } : undefined });
  };

  const testTdx = async () => {
    const id = (tdxId ?? life.keys.tdx?.clientId ?? '').trim();
    const secret = tdxSecret.trim() || life.keys.tdx?.clientSecret || '';
    if (!id || !secret) { setKeyMsg({ text: '請填 Client ID 與 Client Secret', ok: false }); return; }
    setTesting(true);
    const ok = await testTdxKeys(lifeFetcher, { clientId: id, clientSecret: secret }, Date.now()).catch(() => false);
    setTesting(false);
    if (!ok) { setKeyMsg({ text: '連線失敗：金鑰無效、網路不通，或今天的測試次數已用完', ok: false }); return; }
    await saveLifeKeys({ ...life.keys, tdx: { clientId: id, clientSecret: secret } });
    setTdxSecret('');
    setKeyMsg({ text: '已連線，公車即時到站已開啟', ok: true });
  };
  const testCwa = async () => {
    const key = (cwa ?? '').trim();
    if (!key) { setKeyMsg({ text: '請填氣象署授權碼', ok: false }); return; }
    setTesting(true);
    const r = await fetchCwaAlerts(lifeFetcher, key, 'manual');
    setTesting(false);
    if (r.status !== 'fresh' && r.status !== 'cached') { setKeyMsg({ text: r.status === 'tooSoon' ? '剛測試過，請 1 分鐘後再試' : '連線失敗：授權碼無效或網路不通', ok: false }); return; }
    await saveLifeKeys({ ...life.keys, cwa: key });
    setCwa(null);
    setKeyMsg({ text: '已連線，天氣特報已開啟', ok: true });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }} testID="life-settings">
        <ModuleHeader title="生活資訊設定" />

        <Section title="天氣地點" icon="place" right={<Button label="新增" icon="add" size="sm" variant="outline" onPress={() => setLocSheet('new')} testID="loc-add" />}>
          <SwipeGroup>
            {s.locations.map((l, i) => (
              <SwipeRow key={l.id} id={l.id} onPress={() => setLocSheet(l)} testID={`loc-${l.label}`}
                actions={[{ label: '編輯', icon: 'edit', onPress: () => setLocSheet(l) }, { label: '刪除', icon: 'delete', onPress: () => {
                  if (s.locations.length === 1) { toast.show({ message: '至少保留一個地點' }); return; }
                  void save({ ...s, locations: s.locations.filter((x) => x.id !== l.id) }, `已刪除地點「${l.label}」`, s);
                } }]}>
                <View style={{ flexDirection: 'row', paddingVertical: t.space[3] }}>
                  <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{l.label}{i === 0 ? '（今天頁顯示）' : ''}</Text>
                  <Text style={[t.type.body, { color: t.c.ink2 }]}>{l.district}</Text>
                </View>
              </SwipeRow>
            ))}
          </SwipeGroup>
          <Text style={[t.type.caption, { color: t.c.muted }]}>只選到鄉鎮區，不用 GPS。</Text>
        </Section>

        <Section title="常用車班" icon="train" right={<View style={{ flexDirection: 'row', gap: t.space[2] }}><Button label="路線" icon="add" size="sm" variant="outline" onPress={() => setRailSheet(true)} testID="rail-add" /><Button label="站牌" icon="add" size="sm" variant="outline" onPress={() => setBusSheet(true)} testID="bus-add" /></View>}>
          <SwipeGroup>
            {s.rails.map((r) => (
              <SwipeRow key={r.id} id={r.id} testID={`rail-row-${r.id}`} actions={[{ label: '刪除', icon: 'delete', onPress: () => void save({ ...s, rails: s.rails.filter((x) => x.id !== r.id) }, '已刪除路線', s) }]}>
                <Text style={[t.type.body, { color: t.c.ink, paddingVertical: t.space[3] }]}>{r.kind === 'TRA' ? '台鐵' : '高鐵'}　{stationName(r.kind, r.from)} → {stationName(r.kind, r.to)}</Text>
              </SwipeRow>
            ))}
            {s.buses.map((b) => (
              <SwipeRow key={b.id} id={b.id} actions={[{ label: '刪除', icon: 'delete', onPress: () => void save({ ...s, buses: s.buses.filter((x) => x.id !== b.id) }, `已刪除站牌「${b.name}」`, s) }]}>
                <Text style={[t.type.body, { color: t.c.ink, paddingVertical: t.space[3] }]}>公車　{b.name}</Text>
              </SwipeRow>
            ))}
          </SwipeGroup>
          {!s.rails.length && !s.buses.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有常用車班。</Text> : null}
        </Section>

        <Section title="常用油品" icon="fuel">
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {FUEL_KEYS.map((k) => <Chip key={k} role="radio" label={FUEL_LABEL[k]} selected={s.fuel === k} onPress={() => void save({ ...s, fuel: k as FuelKey })} testID={`fuel-${k}`} />)}
          </View>
        </Section>

        <Section title="推播" icon="bell">
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <Chip role="radio" label="降雨與大雨強風提醒：開" selected={s.push !== false} onPress={() => void save({ ...s, push: true })} testID="life-push-on" />
            <Chip role="radio" label="關" selected={s.push === false} onPress={() => void save({ ...s, push: false })} testID="life-push-off" />
          </View>
          <Text style={[t.type.caption, { color: t.c.muted }]}>依早上的預報，在每日摘要時間提醒；不為推播另外查詢。</Text>
        </Section>

        <Section title="選用金鑰" icon="key">
          <Text style={[t.type.caption, { color: t.c.muted }]}>不填也能用天氣、台鐵高鐵時刻表與油價。金鑰只存在這支手機，不同步給家人、不放進邀請碼。</Text>
          <Text style={[t.type.label, { color: t.c.ink }]}>交通部 TDX（台鐵／高鐵時刻表、公車即時到站）{life.keys.tdx ? '・已設定' : ''}</Text>
          <FormField label="Client ID" value={tdxId ?? life.keys.tdx?.clientId ?? ''} onChangeText={setTdxId} autoCapitalize="none" testID="tdx-id" />
          <FormField label="Client Secret" value={tdxSecret} onChangeText={setTdxSecret} placeholder={life.keys.tdx ? '••••••••（已儲存）' : ''} secureTextEntry autoCapitalize="none" testID="tdx-secret" />
          <Button label="測試連線並儲存" size="md" variant="outline" loading={testing} onPress={() => void testTdx()} testID="tdx-test" />
          <Text style={[t.type.label, { color: t.c.ink }]}>中央氣象署（天氣特報）{life.keys.cwa ? '・已設定' : ''}</Text>
          <FormField label="授權碼" value={cwa ?? ''} onChangeText={setCwa} placeholder={life.keys.cwa ? 'CWA-••••••••（已儲存）' : 'CWA-'} autoCapitalize="none" testID="cwa-key" />
          <Button label="測試連線並儲存" size="md" variant="outline" loading={testing} onPress={() => void testCwa()} testID="cwa-test" />
          {keyMsg ? <Notice text={keyMsg.text} tone={keyMsg.ok ? 'info' : 'danger'} testID="key-msg" /> : null}
          {life.keys.tdx || life.keys.cwa ? <Button label="清除金鑰" size="sm" variant="danger-outline" onPress={() => { const prev = life.keys; void saveLifeKeys({}); toast.show({ message: '已清除金鑰', onUndo: async () => { await saveLifeKeys(prev); } }); }} testID="keys-clear" /> : null}
        </Section>

        <Section title="今天已用請求" icon="refresh" testID="life-usage">
          {USAGE_SOURCES.map((k) => (
            <View key={k} style={{ flexDirection: 'row', paddingVertical: 4 }}>
              <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>{LIFE_SOURCES[k].name}</Text>
              <Text style={[t.type.body, { color: t.c.ink }]} testID={`usage-${k}`}>今天已用 {life.usage[k] ?? 0} 次／上限 {LIFE_SOURCES[k].dailyBudget}{life.paused[k] ? '・暫停中' : ''}</Text>
            </View>
          ))}
          <Text style={[t.type.caption, { color: t.c.muted }]}>用到上限的 80% 就停止自動更新，只能手動更新；桌面小工具與通知只讀手機上的結果，不另外查詢。</Text>
        </Section>

        <Section title="資料來源與授權" icon="info">
          {USAGE_SOURCES.map((k) => {
            const src = LIFE_SOURCES[k];
            return (
              <View key={k} style={{ gap: 2, paddingVertical: 4 }}>
                <Text style={[t.type.label, { color: t.c.ink }]}>{src.name}：{src.provider}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{src.license}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{src.limits}</Text>
              </View>
            );
          })}
          {LIFE_UNSUPPORTED.map((u) => <Text key={u.name} style={[t.type.caption, { color: t.c.muted }]} testID={`unsupported-${u.name}`}>{u.name}：尚未支援（{u.reason}）</Text>)}
          <Text style={[t.type.caption, { color: t.c.muted }]}>資料直接從手機向各來源取得，不經過我們的伺服器；查詢日期 {LIFE_CHECKED_AT}。</Text>
        </Section>
      </ScrollView>

      <LocationSheet value={locSheet} onClose={() => setLocSheet(null)} onSave={(l) => {
        const exists = s.locations.some((x) => x.id === l.id);
        void save({ ...s, locations: exists ? s.locations.map((x) => (x.id === l.id ? l : x)) : [...s.locations, l] }, exists ? '已更新地點' : `已新增地點「${l.label}」`, s);
        setLocSheet(null);
      }} />
      <RailSheet visible={railSheet} onClose={() => setRailSheet(false)} onSave={(r) => { void save({ ...s, rails: [...s.rails, r] }, '已新增路線', s); setRailSheet(false); }} />
      <BusSheet visible={busSheet} onClose={() => setBusSheet(false)} onSave={(b) => { void save({ ...s, buses: [...s.buses, b] }, `已新增站牌「${b.name}」`, s); setBusSheet(false); }} />
    </SafeAreaView>
  );
}

function LocationSheet({ value, onClose, onSave }: { value: LifeLocation | 'new' | null; onClose: () => void; onSave: (l: LifeLocation) => void }) {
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

function RailSheet({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (r: LifeRail) => void }) {
  const t = useTheme();
  const [kind, setKind] = useState<RailKind>('TRA');
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="新增常用路線" testID="rail-sheet"
      footer={<Button label="儲存" block onPress={() => {
        if (!from || !to) { setError('請選擇起站與迄站'); return; }
        if (from === to) { setError('起站和迄站不能相同'); return; }
        onSave({ id: uid(), kind, from, to });
        setFrom(null); setTo(null); setError(null);
      }} testID="rail-save" />}>
      <SegmentedControl value={kind} options={[{ value: 'TRA', label: '台鐵' }, { value: 'THSR', label: '高鐵' }]} onChange={(k) => { setKind(k); setFrom(null); setTo(null); }} testID="rail-kind" />
      <Text style={[t.type.label, { color: t.c.muted }]}>起站</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {stationsOf(kind).map((st) => <Chip key={st.id} role="radio" label={st.name} selected={from === st.id} onPress={() => setFrom(st.id)} testID={`from-${st.name}`} />)}
      </View>
      <Text style={[t.type.label, { color: t.c.muted }]}>迄站</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {stationsOf(kind).map((st) => <Chip key={st.id} role="radio" label={st.name} selected={to === st.id} onPress={() => setTo(st.id)} testID={`to-${st.name}`} />)}
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>時刻表一天抓一次，不需要金鑰。</Text>
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}

function BusSheet({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (b: LifeBus) => void }) {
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
