import { accessModeOf, FUEL_KEYS, FUEL_LABEL, PAID_PLATFORM_IDS, stationName, todayTaipei, type FuelKey, type LifeLocation, type LifeSettings } from '@home/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Chip, ModuleHeader, Section, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { subscriptionUrl } from '../../../data/entitlement';
import { saveLifeSettings } from '../../../data/life';
import { sourceRows, type SourceRow } from '../../../data/lifeSources';
import { RailSheet } from '../../../features/RailSheet';
import { BusSheet } from '../../../features/lifeSettings/BusSheet';
import { CardsSheet } from '../../../features/lifeSettings/CardsSheet';
import { LocationSheet } from '../../../features/lifeSettings/LocationSheet';
import { SourceSheet } from '../../../features/lifeSettings/SourceSheet';
import { SourcesSection } from '../../../features/lifeSettings/SourcesSection';
import { useLife } from '../../../features/useLife';
import { useTheme } from '../../../theme';
import { GpsSettingRow } from '../../../features/GpsLocation';
import { GPS_LOCATION_ID } from '@home/shared';

/**
 * 生活資訊・設定（全部只存在這台裝置）：
 * 0. 今天頁顯示：卡片開關、順序與提醒種類
 * 1. 我的地點與常用：天氣地點（只到鄉鎮區）、常用車班、常用油品
 * 2. 通知：降雨與大雨強風提醒
 * 3. 資料來源：每個開放資料來源一列（狀態、今天用量），點進去看授權與限制、設定金鑰（氣象署、TDX）
 */
export default function LifeSettingsScreen() {
  const t = useTheme();
  const toast = useToast();
  const life = useLife();
  const s = life.settings;
  const [locSheet, setLocSheet] = useState<LifeLocation | 'new' | null>(null);
  const [railSheet, setRailSheet] = useState(false);
  const [busSheet, setBusSheet] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  // issue 144 教學的「前往設定」帶 ?source= 直接打開該資料來源
  const { source: sourceParam } = useLocalSearchParams<{ source?: string }>();
  useEffect(() => { if (sourceParam) setSource(sourceParam); }, [sourceParam]);
  const [cardsSheet, setCardsSheet] = useState(false);
  const rows = useMemo(() => (s ? sourceRows({ keys: life.keys, modes: Object.fromEntries(PAID_PLATFORM_IDS.map((p) => [p, accessModeOf(s, p)])), entitlement: life.entitlement, subscriptionReady: !!subscriptionUrl(), usage: life.usage, paused: life.paused, today: todayTaipei(), sharedBy: life.sharedBy }) : []), [s, life.keys, life.sharedBy, life.entitlement, life.usage, life.paused]);
  const openRow: SourceRow | null = rows.find((r) => r.id === source) ?? null;

  if (!s) return <SafeAreaView style={{ flex: 1, backgroundColor: t.c.lifeBg }} />;
  // #92 目前位置不在這裡編輯（由上面的開關控制，只存在 life.gps）
  const manual = s.locations.filter((l) => l.id !== GPS_LOCATION_ID);
  const hasGps = manual.length !== s.locations.length;
  const save = async (next: LifeSettings, message?: string, undo?: LifeSettings) => {
    await saveLifeSettings(next);
    if (message) toast.show({ message, onUndo: undo ? async () => { await saveLifeSettings(undo); } : undefined });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }} testID="life-settings">
        <ModuleHeader title="生活資訊設定" />

        <Section title="今天頁顯示" icon="customize" right={<Button label="自訂" size="sm" variant="outline" onPress={() => setCardsSheet(true)} testID="cards-open" />}>
          <Text style={[t.type.caption, { color: t.c.muted }]}>選擇今天頁要看哪些卡片、排列順序，以及「和你家有關」要哪些提醒。</Text>
        </Section>

        <Section title="天氣地點" icon="place" right={<Button label="新增" icon="add" size="sm" variant="outline" onPress={() => setLocSheet('new')} testID="loc-add" />}>
          <GpsSettingRow gps={life.gps} manualDistricts={manual.map((l) => l.district)} />
          <SwipeGroup>
            {manual.map((l, i) => (
              <SwipeRow key={l.id} id={l.id} onPress={() => setLocSheet(l)} testID={`loc-${l.label}`}
                actions={[{ label: '編輯', icon: 'edit', onPress: () => setLocSheet(l) }, { label: '刪除', icon: 'delete', onPress: () => {
                  if (manual.length === 1) { toast.show({ message: '至少保留一個地點' }); return; }
                  void save({ ...s, locations: s.locations.filter((x) => x.id !== l.id) }, `已刪除地點「${l.label}」`, s);
                } }]}>
                <View style={{ flexDirection: 'row', paddingVertical: t.space[3] }}>
                  <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{l.label}{i === 0 && !hasGps ? '（今天頁顯示）' : ''}</Text>
                  <Text style={[t.type.body, { color: t.c.ink2 }]}>{l.district}</Text>
                </View>
              </SwipeRow>
            ))}
          </SwipeGroup>
          <Text style={[t.type.caption, { color: t.c.muted }]}>手動地點只選到鄉鎮區。目前位置用概略定位（不要求精確位置、不在背景定位），在手機上換算成最近的鄉鎮區，天氣服務只收到鄉鎮區中心點。</Text>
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

        <Section title="通知" icon="bell">
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <Chip role="radio" label="降雨與大雨強風提醒：開" selected={s.push !== false} onPress={() => void save({ ...s, push: true })} testID="life-push-on" />
            <Chip role="radio" label="關" selected={s.push === false} onPress={() => void save({ ...s, push: false })} testID="life-push-off" />
          </View>
          <Text style={[t.type.caption, { color: t.c.muted }]}>依早上的預報，在每日摘要時間提醒；不為推播另外查詢。</Text>
        </Section>

        <SourcesSection rows={rows} onOpen={(r) => setSource(r.id)} />
      </ScrollView>

      <LocationSheet value={locSheet} onClose={() => setLocSheet(null)} onSave={(l) => {
        const exists = s.locations.some((x) => x.id === l.id);
        void save({ ...s, locations: exists ? s.locations.map((x) => (x.id === l.id ? l : x)) : [...s.locations, l] }, exists ? '已更新地點' : `已新增地點「${l.label}」`, s);
        setLocSheet(null);
      }} />
      <RailSheet visible={railSheet} hasTdxKey={!!life.tdx.rail && !('blocked' in life.tdx.rail)} onClose={() => setRailSheet(false)} onSave={(r) => { void save({ ...s, rails: [...s.rails, r] }, '已新增路線', s); setRailSheet(false); }} />
      <SourceSheet row={openRow} life={life} settings={s} onClose={() => setSource(null)} onSaveSettings={(next) => save(next)} />
      <CardsSheet visible={cardsSheet} settings={s} onClose={() => setCardsSheet(false)} onSave={(next) => void save(next)} />
      <BusSheet visible={busSheet} onClose={() => setBusSheet(false)} onSave={(b) => { void save({ ...s, buses: [...s.buses, b] }, `已新增站牌「${b.name}」`, s); setBusSheet(false); }} />
    </SafeAreaView>
  );
}
