import { FUEL_KEYS, FUEL_LABEL, oilView, trendOf, type FuelKey } from '@home/shared';
import { Icon } from '../../../components/Icon';
import { TREND_ICON } from '../../../features/icons';
import { OilTrend } from '../../../features/OilTrend';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Chip, EmptyState, Section, ModuleHeader } from '../../../components';
import { useLife } from '../../../features/useLife';
import { vehicleFuels } from '../../../data/life';
import { isModuleOn } from '../../../data/modules';
import { useSession } from '../../../data/session';
import { SourceCredit } from '../../../features/SourceCredit';
import { useTheme } from '../../../theme';
import { useToday } from '../../../data/today';

/** 油價：本週牌價、下週調幅、近 8 週走勢（只用每週抓到的結果累積，不另外抓歷史）；依家裡車輛顯示油品 */
export default function LifeOil() {
  const t = useTheme();
  const { sync } = useSession();
  const life = useLife();
  const today = useToday();
  const [fuel, setFuel] = useState<FuelKey>('95');
  useEffect(() => { if (life.settings?.fuel) setFuel(life.settings.fuel); }, [life.settings?.fuel]);
  const view = useMemo(() => oilView(life.oil, today), [life.oil, today]);
  const cars = isModuleOn(sync, 'vehicle') ? vehicleFuels(sync).filter((v) => v.fuel) : [];
  const prices = life.oil.map((w) => w.prices[fuel]).filter((p): p is number => p !== undefined);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[4] }}><ModuleHeader title="生活資訊" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 80, gap: t.space[3] }} testID="life-oil-page">
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
          {FUEL_KEYS.map((k) => <Chip key={k} role="radio" label={FUEL_LABEL[k]} selected={fuel === k} onPress={() => setFuel(k)} testID={`oil-fuel-${k}`} />)}
        </View>
        {view ? (
          <Card style={{ gap: t.space[2] }}>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{view.upcoming ? `下週（${view.current.effective.slice(5).replace('-', '/')} 起）` : `本週（${view.current.effective.slice(5).replace('-', '/')} 起）`}</Text>
            <Text style={[t.type.display, { color: t.c.ink }]} testID="oil-price">{view.current.prices[fuel] ?? '—'}<Text style={[t.type.body, { color: t.c.muted }]}> 元／公升</Text></Text>
            {view.diff[fuel] !== undefined ? (() => {
              const d = view.diff[fuel]!;
              const c = d > 0 ? t.c.warning : d < 0 ? t.c.inventory : t.c.ink2;
              // issue 102 漲跌用箭頭＋文字，不只靠顏色
              return (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }} testID="oil-diff">
                  <Icon name={TREND_ICON[trendOf(d)]} size={18} color={c} />
                  <Text style={[t.type.bodyStrong, { color: c }]}>{d === 0 ? '和前一週一樣（不調整）' : `比前一週${d > 0 ? '漲' : '跌'} ${Math.abs(d)} 元`}</Text>
                </View>
              );
            })() : null}
            <OilTrend view={view} hist={life.oil} fuel={fuel} />
            {view.fillUpBefore ? <Text style={[t.type.caption, { color: t.c.warning }]}>下週漲價，週日晚上前加油</Text> : null}
            {cars.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>家裡的車：{cars.map((c) => `${c.name}（${c.fuel}）`).join('、')}</Text> : null}
          </Card>
        ) : <EmptyState icon="fuel" text="還沒有油價。每週日 12:30 後第一次開 App 會取得下週牌價。" />}
        {life.oil.length > 1 ? (
          <Section title={`近 ${life.oil.length} 週走勢`} icon="up">
            {life.oil.map((w) => {
              const p = w.prices[fuel];
              const pct = p === undefined || max === min ? 1 : 0.3 + (0.7 * (p - min)) / (max - min);
              return (
                <View key={w.effective} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: 4 }}>
                  <Text style={[t.type.caption, { color: t.c.muted, width: 48 }]}>{w.effective.slice(5).replace('-', '/')}</Text>
                  <View style={{ flex: 1, height: 8, borderRadius: t.radius.pill, backgroundColor: t.c.surfaceSubtle }}>
                    <View style={{ width: `${Math.round(pct * 100)}%`, height: 8, borderRadius: t.radius.pill, backgroundColor: t.accent }} />
                  </View>
                  <Text style={[t.type.label, { color: t.c.ink, width: 44, textAlign: 'right' }]}>{p ?? '—'}</Text>
                </View>
              );
            })}
            <Text style={[t.type.caption, { color: t.c.muted }]}>新安裝時從中油歷史牌價補齊最近幾週（只抓一次），之後每週抓一次累積。</Text>
          </Section>
        ) : null}
        <SourceCredit ids={['oil', 'oilHistory']} testID="oil-source" />
        <Text style={[t.type.micro, { color: t.c.muted }]}>中油每週日中午公布、週一 0 時生效。</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
