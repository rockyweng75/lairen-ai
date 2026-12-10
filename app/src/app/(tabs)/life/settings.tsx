import { accessModeOf, FUEL_KEYS, FUEL_LABEL, PAID_PLATFORM_IDS, stationName, tdxReady, todayTaipei, type FuelKey, type LifeLocation, type LifeSettings } from '@home/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Chip, Icon, ModuleHeader, TabBar, Section, SettingsGroup, SettingsRow, SwipeGroup, SwipeRow, useToast } from '../../../components';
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

type Tab = 'general' | 'places' | 'transit' | 'sources';
const TABS: Array<{ value: Tab; label: string }> = [{ value: 'general', label: '一般' }, { value: 'places', label: '地點' }, { value: 'transit', label: '車班' }, { value: 'sources', label: '資料來源' }];

/**
 * 生活資訊・設定（頁內分頁：一般｜地點｜車班｜資料來源；?tab= 指定、?source= 直接打開資料來源）（全部只存在這台裝置）：
 * 0. 今天頁：卡片開關、順序與提醒種類；降雨與大雨強風提醒
 * 1. 天氣地點（只到鄉鎮區）、常用車班、常用油品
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
  const { source: sourceParam, tab: tabParam } = useLocalSearchParams<{ source?: string; tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.some((x) => x.value === tabParam) ? (tabParam as Tab) : sourceParam ? 'sources' : 'general');
  useEffect(() => { if (sourceParam) { setTab('sources'); setSource(sourceParam); } }, [sourceParam]);
  useEffect(() => { if (TABS.some((x) => x.value === tabParam)) setTab(tabParam as Tab); }, [tabParam]);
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

        <TabBar value={tab} options={TABS} onChange={setTab} testID="life-settings-tab" />

        {tab === 'general' ? (<>
        <SettingsGroup title="今天頁">
          <SettingsRow icon="customize" label="自訂今天頁" detail="要看哪些卡片、排列順序、和你家有關的提醒" onPress={() => setCardsSheet(true)} testID="cards-open" />
          <SettingsRow icon="bell" label="降雨與大雨強風提醒" detail="依早上的預報，在每日摘要時間提醒；不為推播另外查詢" right={
            <Switch value={s.push !== false} onValueChange={(v) => void save({ ...s, push: v })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="降雨與大雨強風提醒" testID="life-push-toggle" />
          } />
        </SettingsGroup>

        <SettingsGroup title="常用油品">
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap', padding: 12 }} accessibilityRole="radiogroup">
            {FUEL_KEYS.map((k) => <Chip key={k} role="radio" label={FUEL_LABEL[k]} selected={s.fuel === k} onPress={() => void save({ ...s, fuel: k as FuelKey })} testID={`fuel-${k}`} />)}
          </View>
        </SettingsGroup>

        </>) : null}

        {tab === 'places' ? (
        <Section>
          <SettingsGroup>
            <View style={{ paddingVertical: 6, paddingHorizontal: 12 }}><GpsSettingRow gps={life.gps} manualDistricts={manual.map((l) => l.district)} /></View>
          </SettingsGroup>
          <SwipeGroup>
            {manual.map((l, i) => (
              <SwipeRow key={l.id} id={l.id} onPress={() => setLocSheet(l)} testID={`loc-${l.label}`}
                actions={[{ label: '編輯', icon: 'edit', onPress: () => setLocSheet(l) }, { label: '刪除', icon: 'delete', onPress: () => {
                  if (manual.length === 1) { toast.show({ message: '至少保留一個地點' }); return; }
                  void save({ ...s, locations: s.locations.filter((x) => x.id !== l.id) }, `已刪除地點「${l.label}」`, s);
                } }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2] }}>
                  <Icon name="place" size={18} color={t.accent} />
                  <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{l.label}{i === 0 && !hasGps ? '（今天頁顯示）' : ''}</Text>
                  <Text style={[t.type.caption, { color: t.c.ink2 }]}>{l.district}</Text>
                </View>
              </SwipeRow>
            ))}
          </SwipeGroup>
          <SettingsGroup footer="手動地點只選到鄉鎮區。目前位置用概略定位（不要求精確位置、不在背景定位），在手機上換算成最近的鄉鎮區，天氣服務只收到鄉鎮區中心點。">
            <SettingsRow icon="add" label="新增地點" onPress={() => setLocSheet('new')} testID="loc-add" />
          </SettingsGroup>
        </Section>

        ) : null}

        {tab === 'transit' ? (
        <Section>
          {s.rails.length || s.buses.length ? (
            <SwipeGroup>
              {s.rails.map((r) => (
                <SwipeRow key={r.id} id={r.id} testID={`rail-row-${r.id}`} actions={[{ label: '刪除', icon: 'delete', onPress: () => void save({ ...s, rails: s.rails.filter((x) => x.id !== r.id) }, '已刪除路線', s) }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2] }}>
                    <Icon name="train" size={18} color={t.accent} />
                    <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{r.kind === 'TRA' ? '台鐵' : '高鐵'}　{stationName(r.kind, r.from)} → {stationName(r.kind, r.to)}</Text>
                  </View>
                </SwipeRow>
              ))}
              {s.buses.map((b) => (
                <SwipeRow key={b.id} id={b.id} actions={[{ label: '刪除', icon: 'delete', onPress: () => void save({ ...s, buses: s.buses.filter((x) => x.id !== b.id) }, `已刪除站牌「${b.name}」`, s) }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2] }}>
                    <Icon name="bus" size={18} color={t.accent} />
                    <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{b.name}</Text>
                  </View>
                </SwipeRow>
              ))}
            </SwipeGroup>
          ) : null}
          <SettingsGroup footer={!s.rails.length && !s.buses.length ? '還沒有常用車班；加入後今天頁會顯示下一班車。' : undefined}>
            <SettingsRow icon="train" label="新增火車路線" detail="台鐵、高鐵" onPress={() => setRailSheet(true)} testID="rail-add" />
            <SettingsRow icon="bus" label="新增公車站牌" onPress={() => setBusSheet(true)} testID="bus-add" />
          </SettingsGroup>
        </Section>

        ) : null}

        {tab === 'sources' ? <SourcesSection rows={rows} onOpen={(r) => setSource(r.id)} /> : null}
      </ScrollView>

      <LocationSheet value={locSheet} onClose={() => setLocSheet(null)} onSave={(l) => {
        const exists = s.locations.some((x) => x.id === l.id);
        void save({ ...s, locations: exists ? s.locations.map((x) => (x.id === l.id ? l : x)) : [...s.locations, l] }, exists ? '已更新地點' : `已新增地點「${l.label}」`, s);
        setLocSheet(null);
      }} />
      <RailSheet visible={railSheet} hasTdxKey={!!life.tdx.rail && !('blocked' in life.tdx.rail)} onClose={() => setRailSheet(false)} onSave={(r) => { void save({ ...s, rails: [...s.rails, r] }, '已新增路線', s); setRailSheet(false); }} />
      <SourceSheet row={openRow} life={life} settings={s} onClose={() => setSource(null)} onSaveSettings={(next) => save(next)} />
      <CardsSheet visible={cardsSheet} settings={s} tdx={tdxReady(life.tdx.rail) || tdxReady(life.tdx.bus)} onClose={() => setCardsSheet(false)} onSave={(next) => void save(next)} />
      <BusSheet visible={busSheet} onClose={() => setBusSheet(false)} onSave={(b) => { void save({ ...s, buses: [...s.buses, b] }, `已新增站牌「${b.name}」`, s); setBusSheet(false); }} />
    </SafeAreaView>
  );
}
