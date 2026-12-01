import { EmergencyDial } from '../../../features/contacts/LinkedContacts';
import {
  affected, aqiLevel, checkPeriod, claimWindow, currentAir, longHolidays, matchRecalls, periodLabel, SUSPENSION_LABEL,
  currentHour, dayOf, every3h, FUEL_KEYS, FUEL_LABEL, findDistrict, lifeTips, oilView, taipeiTime, todayTaipei, weatherKey, weatherText, WEEKDAY_ZH, weekdayOfDate, alertFor,
  filterTips, lifeCardOn, lifeCards, mainLifeCards, nextDepartures, stationName, type LifeCardId, type LifeTip,
} from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, EmptyState, ModuleHeader, Notice, Section } from '../../../components';
import { CardsSheet } from '../../../features/lifeSettings/CardsSheet';
import { saveLifeSettings } from '../../../data/life';
import { Icon, type IconName } from '../../../components/Icon';
import { LifeTipSheet } from '../../../features/LifeTipSheet';
import { OilTrend } from '../../../features/OilTrend';
import { useLife } from '../../../features/useLife';
import { lifeErrorText, lifeEvents, localInvoices, recallItems, stockList } from '../../../data/life';
import { RecallSheet } from '../../../features/RecallSheet';
import type { RecallHit } from '@home/shared';
import { isModuleOn } from '../../../data/modules';
import { useModuleVisible } from '../../../features/ModuleLock';
import { kindState, type LifeJobProgress } from '../../../data/lifeRefresh';
import { useSession } from '../../../data/session';
import { GpsAskCard, GpsStatus } from '../../../features/GpsLocation';
import { useTheme } from '../../../theme';

/**
 * #87：還沒有資料時，這張卡片的狀態：更新中顯示骨架；失敗顯示「暫時連不上・重試」（只影響這張卡片）。
 */
function CardStatus({ id, title, job, onRetry }: { id: string; title: string; job: LifeJobProgress | null; onRetry: () => void }) {
  const t = useTheme();
  if (job?.state === 'error') {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}暫時連不上，重試`} onPress={onRetry} testID={`life-retry-${id}`}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{lifeErrorText(job.error)}</Text>
          </View>
          <Text style={[t.type.label, { color: t.accent }]}>暫時連不上・重試</Text>
        </Card>
      </Pressable>
    );
  }
  return (
    <Card testID={`life-loading-${id}`} style={{ gap: t.space[2] }}>
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
      <View style={{ height: t.space[3], borderRadius: t.radius.md, backgroundColor: t.c.surfaceSubtle, width: '70%' }} />
      <View style={{ height: t.space[3], borderRadius: t.radius.md, backgroundColor: t.c.surfaceSubtle, width: '45%' }} />
      <Text style={[t.type.caption, { color: t.c.muted }]}>更新中…</Text>
    </Card>
  );
}

const TIP_ICON: Record<LifeTip['kind'], IconName> = { rain: 'umbrella', quilt: 'quilt', humid: 'humidity', storm: 'alert', cold: 'temp', hot: 'temp', oilUp: 'fuel', air: 'wind', mask: 'alert', holiday: 'calendar' };

/** 生活資訊・今天：卡片（天氣、和你家有關、車班、發票、油價、未來一週…）依使用者自訂的開關與順序顯示 */
export default function LifeToday() {
  const t = useTheme();
  const router = useRouter();
  const { sync, me } = useSession();
  const life = useLife();
  // #94：上鎖且還沒解鎖的模組（倉管物品、家庭計劃行程、家計簿發票）不出現在今天頁
  const visible = useModuleVisible();
  const on = (k: 'inventory' | 'plans' | 'ledger') => isModuleOn(sync, k) && visible(k);
  const [recall, setRecall] = useState<RecallHit | null>(null);
  const [tip, setTip] = useState<LifeTip | null>(null);
  const [customize, setCustomize] = useState(false);
  const cards = useMemo(() => lifeCards(life.settings?.cards), [life.settings?.cards]);
  const show = (id: LifeCardId) => lifeCardOn(cards, id);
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
  const airData = home ? life.air[home.district]?.data ?? null : null;
  const aqNow = airData ? currentAir(airData, now) : null;
  const holidays = useMemo(() => longHolidays(life.calendar), [life.calendar]);
  const tips = useMemo(() => filterTips(lifeTips({ forecast: f, today, events: on('plans') ? lifeEvents(sync, today) : [], items: on('inventory') ? stockList(sync) : [], oil, fuel: life.settings?.fuel ?? null, alert, air: airData, holidays }), life.settings?.hiddenTips), [f, today, sync, oil, life.settings, alert, airData, holidays, visible]);
  // #49 停班停課、發票對獎、回收警示
  const sus = life.suspension?.data ?? null;
  const susHit = sus?.active ? affected(sus) : [];
  const draw = life.draws[0] ?? null;
  const lottery = useMemo(() => (draw ? checkPeriod(draw, visible('ledger') && visible('inventory') ? localInvoices(sync, me?.id ?? null) : []) : null), [draw, sync, me, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const recalls = useMemo(() => (life.recalls?.data && on('inventory') ? matchRecalls(life.recalls.data, recallItems(sync), life.recallIgnored) : []), [life.recalls, sync, life.recallIgnored, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const err = w?.status === 'error' ? lifeErrorText(w.error) : w?.status === 'offline' ? '離線中，顯示上次結果' : null;
  // #87：各來源的更新進度（沒有資料時顯示骨架或重試）
  const weatherJob = home ? kindState(life.jobs, 'weather', `weather:${home.district}`) : null;
  const oilJob = kindState(life.jobs, 'oil');
  const invoiceJob = kindState(life.jobs, 'invoice');
  const retry = () => void life.refresh('manual');
  const pendingOrFailed = (job: LifeJobProgress | null) => job?.state === 'loading' || job?.state === 'error';

  const s = life.settings;
  const render: Record<LifeCardId, () => ReactNode> = {
    suspension: () => (sus?.active ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/life/suspension' as never)} testID="life-suspension-banner"
            style={{ backgroundColor: t.c.warningTint, borderRadius: t.radius.xl, padding: t.space[3], gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <Text style={[t.type.bodyStrong, { color: t.c.warning, flex: 1 }]}>停班停課公告・{susHit.length} 縣市</Text>
              <Text style={[t.type.caption, { color: t.c.warning }]}>人事總處{sus.updatedAt ? ` ${sus.updatedAt.slice(-8, -3)}` : ''}</Text>
            </View>
            <Text style={[t.type.caption, { color: t.c.warning }]} numberOfLines={2}>{susHit.length ? susHit.slice(0, 4).map((e) => `${e.county}${SUSPENSION_LABEL[e.status]}`).join('、') : '各縣市照常上班上課'}</Text>
            <Text style={[t.type.label, { color: t.c.warning }]}>看全部縣市 ›</Text>
          </Pressable>
        ) : null),
    weather: () => (f && cur ? (
          <View style={{ backgroundColor: t.c.lifeHero, borderRadius: t.radius.xl, padding: t.space[5], gap: t.space[3] }} testID="life-weather">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}>
              <Text style={[t.type.display, { color: t.c.onLifeHero }]} testID="life-temp">{Math.round(cur.temp)}°</Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.onLifeHero }]}>{weatherText(cur.code)}</Text>
                {td ? <Text style={[t.type.caption, { color: t.c.onLifeHero, opacity: 0.85 }]}>今天 {Math.round(td.min)}–{Math.round(td.max)}°・降雨 {td.rainProb}%</Text> : null}
                <Text style={[t.type.caption, { color: t.c.onLifeHero, opacity: 0.85 }]}>{cur.feels != null ? `體感 ${Math.round(cur.feels)}°・` : ''}濕度 {Math.round(cur.humidity)}%</Text>
                {show('air') && aqNow?.aqi != null ? <Text style={[t.type.caption, { color: t.c.onLifeHero, opacity: 0.85 }]} testID="life-aqi">空氣品質 AQI {Math.round(aqNow.aqi)} {aqiLevel(aqNow.aqi).label}（推估）</Text> : null}
              </View>
            </View>
            {show('hourly') ? <View style={{ flexDirection: 'row', gap: 4 }}>
              {every3h(f, now).map((h) => (
                <View key={h.time} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: h.rainProb >= 60 ? t.c.lifeHeroRain : 'transparent' }}>
                  <Text style={[t.type.micro, { color: t.c.onLifeHero, opacity: 0.85 }]}>{h.time.slice(11, 13)}</Text>
                  <Text style={[t.type.label, { color: t.c.onLifeHero }]}>{Math.round(h.temp)}°</Text>
                  <Text style={[t.type.micro, { color: t.c.onLifeHero }]}>{h.rainProb}%</Text>
                </View>
              ))}
            </View> : null}
          </View>
        ) : pendingOrFailed(weatherJob) ? <CardStatus id="weather" title="天氣" job={weatherJob} onRetry={retry} /> : (
          <Card testID="life-weather-empty"><Text style={[t.type.body, { color: t.c.muted }]}>還沒有天氣資料。下拉可更新；到「設定」選天氣地點。</Text></Card>
        )),
    hourly: () => null,
    air: () => null,
    tips: () => (tips.length ? (
          <Section title="和你家有關" icon="tip" testID="life-tips">
            {tips.map((x) => (
              <Pressable key={x.id} accessibilityRole="button" onPress={() => (x.action.type === 'openDue' ? router.push('/due?filter=maintenance' as never) : x.action.type === 'open' ? router.push(x.action.route as never) : x.action.type !== 'none' ? setTip(x) : undefined)} testID={`life-tip-${x.kind}`}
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
        ) : null),
    rail: () => (s && s.rails.length ? (
          <Section title="常用車班" icon="train" right={<Pressable accessibilityRole="link" onPress={() => router.push('/life/transit' as never)}><Text style={[t.type.label, { color: t.accent }]}>全部 ›</Text></Pressable>} testID="life-rail-card">
            {s.rails.map((r) => {
              const res = life.rails[r.id];
              const next = res?.data ? nextDepartures(res.data, taipeiTime(now), 1)[0] : undefined;
              const job = kindState(life.jobs, 'rail', `rail:${r.id}`);
              const status = !res?.data && job?.state === 'loading' ? '更新中…' : !res?.data && job?.state === 'error' ? '暫時連不上・重試' : null;
              return (
                <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: 6 }}>
                  <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]} numberOfLines={1}>{r.kind === 'TRA' ? '台鐵' : '高鐵'} {stationName(r.kind, r.from)} → {stationName(r.kind, r.to)}</Text>
                  {status === '暫時連不上・重試' && !res?.error?.match(/needKey|locked|subscriptionUnavailable|unauthorized/) ? (
                    <Pressable accessibilityRole="button" onPress={retry} testID={`life-retry-rail-${r.id}`}><Text style={[t.type.label, { color: t.accent }]}>{status}</Text></Pressable>
                  ) : (
                    <Text style={[next ? t.type.bodyStrong : t.type.caption, { color: next ? t.c.ink : t.c.muted }]}>{next ? `${next.dep} ${next.type}` : status === '更新中…' ? status : res?.error ? lifeErrorText(res.error) : res?.data ? '今天沒車了' : '還沒有時刻表'}</Text>
                  )}
                </View>
              );
            })}
          </Section>
        ) : null),
    invoice: () => (draw && lottery ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/life/invoice' as never)} testID="life-invoice-card"
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: lottery.wins.length ? t.c.inventoryTint : t.c.surface, borderWidth: 1, borderColor: t.c.lifeBorder }}>
            <Icon name="receipt" size={20} color={lottery.wins.length ? t.c.inventory : t.c.muted} />
            <View style={{ flex: 1 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{lottery.wins.length ? `${periodLabel(draw.period)}發票中了 ${lottery.wins.length} 張・共 $${lottery.total.toLocaleString('en-US')}` : lottery.checked ? `${periodLabel(draw.period)} ${lottery.checked} 張都沒中` : `${periodLabel(draw.period)}已開獎`}</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{lottery.wins.length ? `領獎到 ${claimWindow(draw.period).to.replace(/-/g, '/')}` : lottery.checked ? '下期再加油' : '掃發票或登錄採購後會自動對獎'}</Text>
            </View>
            <Text style={[t.type.label, { color: t.accent }]}>{lottery.wins.length ? '看中獎 ›' : '對獎 ›'}</Text>
          </Pressable>
        ) : !draw && pendingOrFailed(invoiceJob) ? <CardStatus id="invoice" title="發票對獎" job={invoiceJob} onRetry={retry} /> : null),
    recall: () => (recalls.map((h) => (
          <Pressable key={`${h.notice.id}:${h.itemId}`} accessibilityRole="button" onPress={() => setRecall(h)} testID={`life-recall-${h.itemName}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.warningTint }}>
            <Icon name="warning" size={20} color={t.c.warning} />
            <View style={{ flex: 1 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>你家的「{h.itemName}」可能在回收名單</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]} numberOfLines={1}>食藥署{h.notice.date ? ` ${h.notice.date.slice(5).replace('-', '/')}` : ''}・{h.notice.title}</Text>
            </View>
            <Text style={[t.type.label, { color: t.c.warning }]}>查看</Text>
          </Pressable>
        ))),
    oil: () => (!oil && !life.oil.length && pendingOrFailed(oilJob) ? <CardStatus id="oil" title="本週油價" job={oilJob} onRetry={retry} /> : <Pressable accessibilityRole="button" onPress={() => router.push('/life/oil' as never)} testID="life-oil">
          <Card style={{ gap: t.space[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{oil?.upcoming ? '下週油價' : '本週油價'}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{oil ? `中油・${oil.current.effective.slice(5).replace('-', '/')} 起` : '中油'}</Text>
            </View>
            <OilTrend view={oil} hist={life.oil} fuel={life.settings?.fuel ?? null} />
            {oil ? (
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {FUEL_KEYS.map((k) => {
                  const d = oil.diff[k];
                  const mine = life.settings?.fuel === k;
                  return (
                    <View key={k} style={{ flex: 1, alignItems: 'center', gap: 1, paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: mine ? t.c.lifeTint : t.c.surfaceSubtle }} testID={`oil-${k}`}>
                      <Text style={[t.type.micro, { color: t.c.muted }]}>{FUEL_LABEL[k]}{mine ? '・常用' : ''}</Text>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{oil.current.prices[k] ?? '—'}</Text>
                      <Text style={[t.type.micro, { color: d && d > 0 ? t.c.warning : d && d < 0 ? t.c.inventory : t.c.muted }]}>{d === undefined ? '' : d === 0 ? '不調整' : `${d > 0 ? '漲' : '跌'} ${Math.abs(d)}`}</Text>
                    </View>
                  );
                })}
              </View>
            ) : <Text style={[t.type.caption, { color: t.c.muted }]}>每週日 12:30 後更新下週油價。</Text>}
            {oil?.fillUpBefore ? <Text style={[t.type.caption, { color: t.c.warning }]}>下週漲價，週日晚上前加油</Text> : null}
          </Card>
        </Pressable>),
    week: () => (f ? (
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
        ) : null),
  };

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
        <ModuleHeader title="生活資訊" right={<Button icon="customize" label="自訂" size="sm" variant="outline" onPress={() => setCustomize(true)} testID="life-customize" />} />
        <Text style={[t.type.caption, { color: t.c.muted, marginTop: -t.space[2] }]} testID="life-updated">{home ? `${home.label}・${home.district}` : ''}{w?.at ? `・${taipeiTime(w.at)} 更新` : ''}</Text>
        {life.on && life.settings ? <GpsAskCard gps={life.gps} /> : null}
        <GpsStatus gps={life.gps} />
        <EmergencyDial />
        {err ? <Notice text={err} tone="info" testID="life-error" /> : null}
        {mainLifeCards(cards).filter(show).map((id) => {
          // 沒內容的卡片（沒有公告、沒開獎、沒有回收）不佔位置
          const node = render[id]();
          if (node == null || node === false || (Array.isArray(node) && !node.length)) return null;
          return <View key={id} style={{ gap: t.space[3] }} testID={`life-card-${id}`}>{node}</View>;
        })}
        {!mainLifeCards(cards).some(show) ? <EmptyState icon="weather" text="今天頁沒有要顯示的卡片。" actionLabel="自訂今天頁" onAction={() => setCustomize(true)} testID="life-cards-empty" /> : null}
        <Text style={[t.type.micro, { color: t.c.muted }]}>天氣與空品：Weather data by Open-Meteo.com（CC BY 4.0，空品為 CAMS 模型推估）。油價：台灣中油公開牌價。</Text>
      </ScrollView>
      <LifeTipSheet tip={tip} forecast={f} onClose={() => setTip(null)} />
      <RecallSheet hit={recall} onClose={() => setRecall(null)} />
      {s ? <CardsSheet visible={customize} settings={s} onClose={() => setCustomize(false)} onSave={(next) => void saveLifeSettings(next)} /> : null}
    </SafeAreaView>
  );
}
