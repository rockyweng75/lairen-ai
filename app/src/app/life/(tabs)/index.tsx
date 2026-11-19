import {
  currentHour, dayOf, every3h, FUEL_KEYS, FUEL_LABEL, findDistrict, lifeTips, oilView, taipeiTime, todayTaipei, weatherKey, weatherText, WEEKDAY_ZH, weekdayOfDate, alertFor,
  type LifeTip,
} from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, EmptyState, ModuleHeader, Notice, Section } from '../../../components';
import { Icon, type IconName } from '../../../components/Icon';
import { LifeTipSheet } from '../../../features/LifeTipSheet';
import { useLife } from '../../../features/useLife';
import { lifeErrorText, lifeEvents, stockList } from '../../../data/life';
import { isModuleOn } from '../../../data/modules';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';

const TIP_ICON: Record<LifeTip['kind'], IconName> = { rain: 'umbrella', quilt: 'quilt', humid: 'humidity', storm: 'alert', cold: 'temp', hot: 'temp', oilUp: 'fuel' };

/** 生活資訊・今天：目前天氣、逐 3 小時、和你家有關、油價卡、未來一週降雨 */
export default function LifeToday() {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const life = useLife();
  const [tip, setTip] = useState<LifeTip | null>(null);
  const now = Date.now();
  const today = todayTaipei();
  const home = life.settings?.locations[0] ?? null;
  const w = home ? life.weather[weatherKey(home)] : undefined;
  const f = w?.data ?? null;
  const cur = f ? currentHour(f, now) : null;
  const td = f ? dayOf(f, today) : null;
  const county = home ? findDistrict(home.district)?.county ?? null : null;
  const alert = alertFor(life.alerts?.data ?? null, county);
  const oil = useMemo(() => oilView(life.oil, today), [life.oil, today]);
  const tips = useMemo(() => lifeTips({ forecast: f, today, events: lifeEvents(sync, today), items: isModuleOn(sync, 'inventory') ? stockList(sync) : [], oil, fuel: life.settings?.fuel ?? null, alert }), [f, today, sync, oil, life.settings, alert]);
  const err = w?.status === 'error' ? lifeErrorText(w.error) : w?.status === 'offline' ? '離線中，顯示上次結果' : null;

  if (!life.on) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
        <View style={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4] }}>
          <ModuleHeader title="生活資訊" />
          <EmptyState icon="weather" text="生活資訊模組已停用，停用時不會發出任何查詢。" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <ScrollView
        contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }}
        refreshControl={<RefreshControl refreshing={life.busy} onRefresh={() => void life.refresh('manual')} tintColor={t.accent} />}
        testID="life-today"
      >
        <ModuleHeader title="生活資訊" />
        <Text style={[t.type.caption, { color: t.c.muted, marginTop: -t.space[2] }]} testID="life-updated">{home ? `${home.label}・${home.district}` : ''}{w?.at ? `・${taipeiTime(w.at)} 更新` : ''}</Text>
        {err ? <Notice text={err} tone="info" testID="life-error" /> : null}

        {f && cur ? (
          <View style={{ backgroundColor: t.c.lifeHero, borderRadius: t.radius.xl, padding: t.space[5], gap: t.space[3] }} testID="life-weather">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}>
              <Text style={[t.type.display, { color: t.c.onAccent }]} testID="life-temp">{Math.round(cur.temp)}°</Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.onAccent }]}>{weatherText(cur.code)}</Text>
                {td ? <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.85 }]}>今天 {Math.round(td.min)}–{Math.round(td.max)}°・降雨 {td.rainProb}%</Text> : null}
                <Text style={[t.type.caption, { color: t.c.onAccent, opacity: 0.85 }]}>{cur.feels != null ? `體感 ${Math.round(cur.feels)}°・` : ''}濕度 {Math.round(cur.humidity)}%</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {every3h(f, now).map((h) => (
                <View key={h.time} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: h.rainProb >= 60 ? t.c.info : 'transparent' }}>
                  <Text style={[t.type.micro, { color: t.c.onAccent, opacity: 0.85 }]}>{h.time.slice(11, 13)}</Text>
                  <Text style={[t.type.label, { color: t.c.onAccent }]}>{Math.round(h.temp)}°</Text>
                  <Text style={[t.type.micro, { color: t.c.onAccent }]}>{h.rainProb}%</Text>
                </View>
              ))}
            </View>
          </View>
        ) : (
          <Card testID="life-weather-empty"><Text style={[t.type.body, { color: t.c.muted }]}>{life.busy ? '正在取得天氣…' : '還沒有天氣資料。下拉可更新；到「設定」選天氣地點。'}</Text></Card>
        )}

        {tips.length ? (
          <Section title="和你家有關" icon="tip" testID="life-tips">
            {tips.map((x) => (
              <Pressable key={x.id} accessibilityRole="button" onPress={() => (x.action.type === 'openDue' ? router.push('/due?filter=maintenance' as never) : x.action.type !== 'none' ? setTip(x) : undefined)} testID={`life-tip-${x.kind}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: x.kind === 'rain' || x.kind === 'storm' ? t.c.infoTint : x.kind === 'oilUp' ? t.c.warningTint : t.c.lifeTint }}>
                <Icon name={TIP_ICON[x.kind]} size={20} color={x.kind === 'rain' || x.kind === 'storm' ? t.c.info : x.kind === 'oilUp' ? t.c.warning : t.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{x.title}</Text>
                  <Text style={[t.type.caption, { color: t.c.ink2 }]}>{x.body}</Text>
                </View>
                {x.actionLabel ? <Text style={[t.type.label, { color: t.accent }]}>{x.actionLabel}</Text> : null}
              </Pressable>
            ))}
          </Section>
        ) : null}

        <Pressable accessibilityRole="button" onPress={() => router.push('/life/oil' as never)} testID="life-oil">
          <Card style={{ gap: t.space[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{oil?.upcoming ? '下週油價' : '本週油價'}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{oil ? `中油・${oil.current.effective.slice(5).replace('-', '/')} 起` : '中油'}</Text>
            </View>
            {oil ? (
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {FUEL_KEYS.map((k) => {
                  const d = oil.diff[k];
                  const mine = life.settings?.fuel === k;
                  return (
                    <View key={k} style={{ flex: 1, alignItems: 'center', gap: 1, paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: mine ? t.c.lifeTint : t.c.surfaceSubtle }} testID={`oil-${k}`}>
                      <Text style={[t.type.micro, { color: t.c.muted }]}>{FUEL_LABEL[k]}{mine ? '・常用' : ''}</Text>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{oil.current.prices[k] ?? '—'}</Text>
                      <Text style={[t.type.micro, { color: d && d > 0 ? t.c.warning : t.c.muted }]}>{d === undefined ? '' : d === 0 ? '持平' : `${d > 0 ? '+' : ''}${d}`}</Text>
                    </View>
                  );
                })}
              </View>
            ) : <Text style={[t.type.caption, { color: t.c.muted }]}>每週日 12:30 後更新下週油價。</Text>}
            {oil?.fillUpBefore ? <Text style={[t.type.caption, { color: t.c.warning }]}>下週漲價，週日晚上前加油</Text> : null}
          </Card>
        </Pressable>

        {f ? (
          <Section title="未來一週" icon="rain">
            {f.daily.filter((d) => d.date >= today).map((d) => (
              <View key={d.date} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: 6 }}>
                <Text style={[t.type.body, { color: t.c.ink2, width: 52 }]}>{d.date === today ? '今天' : `週${WEEKDAY_ZH[weekdayOfDate(d.date)]}`}</Text>
                <Text style={[t.type.caption, { color: t.c.muted, width: 64 }]}>{weatherText(d.code)}</Text>
                <Text style={[t.type.caption, { color: t.c.ink2, flex: 1 }]}>{Math.round(d.min)}–{Math.round(d.max)}°</Text>
                <Text style={[t.type.label, { color: t.c.info, width: 44, textAlign: 'right' }]}>{d.rainProb}%</Text>
              </View>
            ))}
          </Section>
        ) : null}

        <Text style={[t.type.micro, { color: t.c.muted }]}>天氣資料：Weather data by Open-Meteo.com（CC BY 4.0）。油價：台灣中油公開牌價。</Text>
      </ScrollView>
      <LifeTipSheet tip={tip} forecast={f} onClose={() => setTip(null)} />
    </SafeAreaView>
  );
}
