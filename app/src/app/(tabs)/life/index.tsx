import { EmergencyDial } from '../../../features/contacts/LinkedContacts';
import {
  affected, aqiLevel, checkPeriod, claimWindow, currentAir, longHolidays, matchRecalls, periodLabel, SUSPENSION_LABEL,
  currentHour, dayOf, every3h, FUEL_KEYS, FUEL_LABEL, findDistrict, lifeTips, oilView, taipeiTime, todayTaipei, weatherKey, weatherText, WEEKDAY_ZH, weekdayOfDate, alertFor,
  filterTips, lifeCardOn, lifeCards, mainLifeCards, nextDepartures, stationName, type LifeCardId, type LifeTip,
  aqiTone, lifeA11y, trendOf, uvLevel, weatherKind, windLevel,
  almanacOf, cardAllowed, categoriesOf, categoryOn, sunscreenWindow, tdxReady, upcomingFestivals,
} from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, EmptyState, ModuleHeader, Notice, Paper, Section } from '../../../components';
import { CardsSheet } from '../../../features/lifeSettings/CardsSheet';
import { saveLifeSettings } from '../../../data/life';
import { Icon, type IconName } from '../../../components/Icon';
import { LifeTipSheet } from '../../../features/LifeTipSheet';
import { OilTrend } from '../../../features/OilTrend';
import { useLife } from '../../../features/useLife';
import { lifeErrorText, lifeEvents, localInvoices, purchaseList, recallItems, stockList } from '../../../data/life';
import { RecallSheet } from '../../../features/RecallSheet';
import type { RecallHit } from '@home/shared';
import { isModuleOn } from '../../../data/modules';
import { useModuleVisible } from '../../../features/ModuleLock';
import { kindState, type LifeJobProgress } from '../../../data/lifeRefresh';
import { useSession } from '../../../data/session';
import { GpsAskCard, GpsStatus } from '../../../features/GpsLocation';
import { SourceCredit } from '../../../features/SourceCredit';
import { useTheme } from '../../../theme';
import { HeroStat, IconBox, TileHeader } from '../../../features/LifeTiles';
import { LIFE_STAT_ICON, TREND_ICON, WEATHER_ICON } from '../../../features/icons';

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

const TIP_ICON: Record<LifeTip['kind'], IconName> = { rain: 'umbrella', quilt: 'quilt', humid: 'humidity', storm: 'alert', cold: 'temp', hot: 'temp', oilUp: 'fuel', air: 'wind', mask: 'alert', holiday: 'calendar', uv: 'uv', sunset: 'clear', festival: 'shopping' };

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
  // #64 分類：關閉的分類卡片不顯示（停班停課是安全資訊，一律可顯示）
  const cats = useMemo(() => (life.settings ? categoriesOf(life.settings, tdxReady(life.tdx.rail) || tdxReady(life.tdx.bus)) : null), [life.settings, life.tdx]);
  const catOn = (id: Parameters<typeof categoryOn>[1]) => !cats || categoryOn(cats, id);
  const show = (id: LifeCardId) => lifeCardOn(cards, id) && (!cats || cardAllowed(cats, id));
  const params = useLocalSearchParams<{ customize?: string }>();
  useEffect(() => { if (params.customize) setCustomize(true); }, [params.customize]);
  const now = Date.now();
  const today = todayTaipei();
  const home = life.settings?.locations[0] ?? null;
  const w = home && catOn('weather') ? life.weather[weatherKey(home)] : undefined;
  const f = w?.data ?? null;
  const cur = f ? currentHour(f, now) : null;
  const td = f ? dayOf(f, today) : null;
  const county = home ? findDistrict(home.district)?.county ?? null : null;
  const alert = alertFor(life.alerts?.data ?? null, county);
  const oil = useMemo(() => (catOn('oil') ? oilView(life.oil, today) : null), [life.oil, today, cats]); // eslint-disable-line react-hooks/exhaustive-deps
  const airData = home && catOn('air') ? life.air[home.district]?.data ?? null : null;
  const aqNow = airData ? currentAir(airData, now) : null;
  // issue 102 紫外線：今天最高（晚上目前這小時是 0，看最高值比較有用）；舊快取沒有這欄時不顯示
  const uvNow = td?.uvMax ?? cur?.uv ?? null;
  const holidays = useMemo(() => longHolidays(life.calendar), [life.calendar]);
  // #64 節氣與農民曆（手機計算）
  const alm = useMemo(() => almanacOf(today), [today]);
  const fest = useMemo(() => upcomingFestivals(today, 1)[0] ?? null, [today]);
  const sun = f && td ? { rise: td.sunrise ?? null, set: td.sunset ?? null, uv: sunscreenWindow(f, today) } : null;
  const tips = useMemo(() => filterTips(lifeTips({ forecast: f, today, events: on('plans') ? lifeEvents(sync, today) : [], items: on('inventory') ? stockList(sync) : [], oil, fuel: life.settings?.fuel ?? null, alert, air: airData, holidays, nowTime: taipeiTime(now), purchases: on('inventory') ? purchaseList(sync, today) : [] }), life.settings?.hiddenTips), [f, today, sync, oil, life.settings, alert, airData, holidays, visible, Math.floor(now / 600000)]); // eslint-disable-line react-hooks/exhaustive-deps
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
              <IconBox icon={LIFE_STAT_ICON.suspension} fg={t.c.warning} bg={t.c.surface} label={`停班停課公告，${susHit.length} 縣市`} testID="life-suspension-icon" />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.warning }]}>{susHit.length} 縣市停班課</Text>
                <Text style={[t.type.caption, { color: t.c.warning }]}>人事總處{sus.updatedAt ? ` ${sus.updatedAt.slice(-8, -3)}` : ''}</Text>
              </View>
            </View>
            <Text style={[t.type.caption, { color: t.c.warning }]} numberOfLines={2}>{susHit.length ? susHit.slice(0, 4).map((e) => `${e.county}${SUSPENSION_LABEL[e.status]}`).join('、') : '各縣市照常上班上課'}</Text>
            <Text style={[t.type.label, { color: t.c.warning }]}>看全部縣市 ›</Text>
          </Pressable>
        ) : null),
    weather: () => (f && cur ? (
          <Paper variant="clipping" pageBg={t.c.lifeBg} style={{ gap: t.space[4], marginHorizontal: t.space[1] }} testID="life-weather">{/* issue 226：生活資訊的主紙是一則剪報 */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
              <Icon name={WEATHER_ICON[weatherKind(cur.code)]} size={52} strokeWidth={1.8} color={t.c.paperInk} label={lifeA11y.weather(cur.code, cur.temp)} testID="life-weather-icon" />
              <Text style={[t.type.display, { color: t.c.paperInk }]} testID="life-temp" aria-hidden>{Math.round(cur.temp)}°</Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.paperInk }]}>{weatherText(cur.code)}</Text>
                {td ? <Text style={[t.type.caption, { color: t.c.paperInk, opacity: 0.85 }]}>今天 {Math.round(td.min)}–{Math.round(td.max)}°</Text> : null}
                <Text style={[t.type.caption, { color: t.c.paperInk, opacity: 0.85 }]}>{cur.feels != null ? `體感 ${Math.round(cur.feels)}°・` : ''}濕度 {Math.round(cur.humidity)}%</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space[3] }} testID="life-stats">
              <HeroStat icon={LIFE_STAT_ICON.rain} value={`${td?.rainProb ?? cur.rainProb}%`} label="降雨" a11y={lifeA11y.rain(td?.rainProb ?? cur.rainProb)} testID="life-stat-rain" />
              {uvNow != null ? <HeroStat icon={LIFE_STAT_ICON.uv} value={String(Math.round(uvNow))} label="紫外線" level={uvLevel(uvNow)} a11y={lifeA11y.uv(uvNow)} testID="life-stat-uv" /> : null}
              {show('air') && aqNow?.aqi != null ? <HeroStat icon={LIFE_STAT_ICON.air} value={String(Math.round(aqNow.aqi))} label="空品（推估）" level={aqiTone(aqNow.aqi)} a11y={`${lifeA11y.aqi(aqNow.aqi)}，模型推估`} testID="life-aqi" /> : null}
              {cur.wind != null ? <HeroStat icon={LIFE_STAT_ICON.wind} value={`${Math.round(cur.wind)} m/s`} label="風" level={windLevel(cur.wind)} a11y={lifeA11y.wind(cur.wind)} testID="life-stat-wind" /> : null}
            </View>
            {show('hourly') ? <View style={{ flexDirection: 'row', gap: 4 }}>
              {every3h(f, now).map((h) => (
                <View key={h.time} accessible accessibilityLabel={`${Number(h.time.slice(11, 13))} 點，${lifeA11y.weather(h.code, h.temp)}，${lifeA11y.rain(h.rainProb)}`} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: h.rainProb >= 60 ? t.c.lifeTint : 'transparent' }}>
                  <Text style={[t.type.micro, { color: t.c.paperInk, opacity: 0.85 }]}>{h.time.slice(11, 13)}</Text>
                  <Icon name={WEATHER_ICON[weatherKind(h.code)]} size={18} color={t.c.paperInk} label={lifeA11y.weather(h.code, h.temp)} />
                  <Text style={[t.type.label, { color: t.c.paperInk }]}>{Math.round(h.temp)}°</Text>
                  <Text style={[t.type.micro, { color: t.c.paperInk }]}>{h.rainProb}%</Text>
                </View>
              ))}
            </View> : null}
            {sun && (sun.rise || sun.set || sun.uv) ? (
              <Text style={[t.type.caption, { color: t.c.paperInk }]} testID="life-sun">
                {[sun.rise ? `日出 ${sun.rise}` : null, sun.set ? `日落 ${sun.set}` : null, sun.uv ? `防曬 ${sun.uv.from}–${sun.uv.to}` : null].filter(Boolean).join('・')}
              </Text>
            ) : null}
            <SourceCredit ids={show('air') && aqNow?.aqi != null ? ['weather', 'airQuality'] : ['weather']} at={w?.at} color={t.c.paperMuted} testID="life-weather-source" />
          </Paper>
        ) : pendingOrFailed(weatherJob) ? <CardStatus id="weather" title="天氣" job={weatherJob} onRetry={retry} /> : (
          <Card testID="life-weather-empty"><Text style={[t.type.body, { color: t.c.muted }]}>還沒有天氣資料。下拉可更新；到「設定」選天氣地點。</Text></Card>
        )),
    hourly: () => null,
    air: () => null,
    almanac: () => (alm ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/life/almanac' as never)} testID="life-almanac">
            <Card style={{ gap: t.space[2] }}>
              <TileHeader icon="calendar" fg={t.c.info} bg={t.c.infoTint} iconLabel="節氣與農民曆" testID="life-almanac-head"
                value={`農曆${alm.lunar}`} source={`${alm.year.name}年（${alm.year.zodiac}）・${alm.day}日`} />
              <Text style={[t.type.body, { color: t.c.ink2 }]} testID="life-almanac-term">
                {alm.termToday ? `今天${alm.termToday}` : `${alm.current.name}・${alm.next.days} 天後${alm.next.name}（${alm.next.date.slice(5).replace('-', '/')}）`}
                {fest && !(fest.name === alm.next.name && fest.date === alm.next.date) ? `・${fest.days === 0 ? `今天${fest.name}` : `${fest.name}還有 ${fest.days} 天`}` : ''}
              </Text>
              {life.settings?.yiJi !== false ? <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1} testID="life-almanac-yiji">宜 {alm.yi.join('、')}　忌 {alm.ji.join('、')}</Text> : null}
            </Card>
          </Pressable>
        ) : null),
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
          <Card testID="life-rail-card">
            <TileHeader icon={LIFE_STAT_ICON.rail} fg={t.c.info} bg={t.c.infoTint} value="常用車班" source="下一班車" iconLabel="常用車班"
              right={<Pressable accessibilityRole="link" onPress={() => router.push('/life/transit' as never)}><Text style={[t.type.label, { color: t.accent }]}>全部 ›</Text></Pressable>} />
            {s.rails.map((r) => {
              const res = life.rails[r.id];
              const next = res?.data ? nextDepartures(res.data, taipeiTime(now), 1)[0] : undefined;
              const job = kindState(life.jobs, 'rail', `rail:${r.id}`);
              const status = !res?.data && job?.state === 'loading' ? '更新中…' : !res?.data && job?.state === 'error' ? '暫時連不上・重試' : null;
              return (
                <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: 6 }}>
                  <Icon name="train" size={18} color={t.c.muted} label={r.kind === 'TRA' ? '台鐵' : '高鐵'} />
                  <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]} numberOfLines={1}>{r.kind === 'TRA' ? '台鐵' : '高鐵'} {stationName(r.kind, r.from)} → {stationName(r.kind, r.to)}</Text>
                  {status === '暫時連不上・重試' && !res?.error?.match(/needKey|locked|subscriptionUnavailable|unauthorized/) ? (
                    <Pressable accessibilityRole="button" onPress={retry} testID={`life-retry-rail-${r.id}`}><Text style={[t.type.label, { color: t.accent }]}>{status}</Text></Pressable>
                  ) : (
                    <Text style={[next ? t.type.bodyStrong : t.type.caption, { color: next ? t.c.ink : t.c.muted }]}>{next ? `${next.dep} ${next.type}` : status === '更新中…' ? status : res?.error ? lifeErrorText(res.error) : res?.data ? '今天沒車了' : '還沒有時刻表'}</Text>
                  )}
                </View>
              );
            })}
            <SourceCredit ids={['tdxTimetable']} at={Math.max(0, ...s.rails.map((r) => life.rails[r.id]?.at ?? 0)) || null} testID="life-rail-source" />
          </Card>
        ) : null),
    invoice: () => (draw && lottery ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/life/invoice' as never)} testID="life-invoice-card"
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: lottery.wins.length ? t.c.inventoryTint : t.c.surface, borderWidth: 1, borderColor: t.c.lifeBorder }}>
            <IconBox icon={LIFE_STAT_ICON.invoice} fg={lottery.wins.length ? t.c.inventory : t.c.info} bg={lottery.wins.length ? t.c.surface : t.c.infoTint} label={lottery.wins.length ? `發票中獎 ${lottery.wins.length} 張` : '發票對獎'} testID="life-invoice-icon" />
            <View style={{ flex: 1 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{lottery.wins.length ? `${periodLabel(draw.period)}發票中了 ${lottery.wins.length} 張・共 $${lottery.total.toLocaleString('en-US')}` : lottery.checked ? `${periodLabel(draw.period)} ${lottery.checked} 張都沒中` : `${periodLabel(draw.period)}已開獎`}</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{lottery.wins.length ? `領獎到 ${claimWindow(draw.period).to.replace(/-/g, '/')}` : lottery.checked ? '下期再加油' : '掃發票或登錄採購後會自動對獎'}</Text>
              <SourceCredit ids={['invoice']} testID="life-invoice-source" />
            </View>
            <Text style={[t.type.label, { color: t.accent }]}>{lottery.wins.length ? '看中獎 ›' : '對獎 ›'}</Text>
          </Pressable>
        ) : !draw && pendingOrFailed(invoiceJob) ? <CardStatus id="invoice" title="發票對獎" job={invoiceJob} onRetry={retry} /> : null),
    recall: () => (recalls.map((h) => (
          <Pressable key={`${h.notice.id}:${h.itemId}`} accessibilityRole="button" onPress={() => setRecall(h)} testID={`life-recall-${h.itemName}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.warningTint }}>
            <IconBox icon={LIFE_STAT_ICON.recall} fg={t.c.warning} bg={t.c.surface} label="回收警示" />
            <View style={{ flex: 1 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>你家的「{h.itemName}」可能在回收名單</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]} numberOfLines={1}>食藥署{h.notice.date ? ` ${h.notice.date.slice(5).replace('-', '/')}` : ''}・{h.notice.title}</Text>
            </View>
            <Text style={[t.type.label, { color: t.c.warning }]}>查看</Text>
          </Pressable>
        ))),
    oil: () => (!oil && !life.oil.length && pendingOrFailed(oilJob) ? <CardStatus id="oil" title="本週油價" job={oilJob} onRetry={retry} /> : <Pressable accessibilityRole="button" onPress={() => router.push('/life/oil' as never)} testID="life-oil">
          <Card style={{ gap: t.space[2] }}>
            <TileHeader icon={LIFE_STAT_ICON.oil} fg={t.c.warning} bg={t.c.warningTint} iconLabel="油價" testID="life-oil-head"
              value={oil?.upcoming ? '下週油價' : '本週油價'} source={oil ? `${oil.current.effective.slice(5).replace('-', '/')} 起` : null} />
            <OilTrend view={oil} hist={life.oil} fuel={life.settings?.fuel ?? null} />
            {oil ? (
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {FUEL_KEYS.map((k) => {
                  const d = oil.diff[k];
                  const mine = life.settings?.fuel === k;
                  const tc = d && d > 0 ? t.c.warning : d && d < 0 ? t.c.inventory : t.c.muted;
                  return (
                    <View key={k} accessible accessibilityLabel={`${lifeA11y.oil(FUEL_LABEL[k], oil.current.prices[k], d)}${mine ? '，常用' : ''}`} style={{ flex: 1, alignItems: 'center', gap: 1, paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: mine ? t.c.lifeTint : t.c.surfaceSubtle }} testID={`oil-${k}`}>
                      <Text style={[t.type.micro, { color: t.c.muted }]}>{FUEL_LABEL[k]}{mine ? '・常用' : ''}</Text>
                      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{oil.current.prices[k] ?? '—'}</Text>
                      {d === undefined ? null : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                          <Icon name={TREND_ICON[trendOf(d)]} size={12} color={tc} label={d === 0 ? '不調整' : d > 0 ? `漲 ${Math.abs(d)}` : `跌 ${Math.abs(d)}`} testID={`oil-trend-${k}`} />
                          <Text style={[t.type.micro, { color: tc }]}>{d === 0 ? '不調整' : Math.abs(d)}</Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            ) : <Text style={[t.type.caption, { color: t.c.muted }]}>每週日 12:30 後更新下週油價。</Text>}
            {oil?.fillUpBefore ? <Text style={[t.type.caption, { color: t.c.warning }]}>下週漲價，週日晚上前加油</Text> : null}
            <SourceCredit ids={['oil']} note={oil ? `${oil.current.effective.slice(5).replace('-', '/')} 起生效` : undefined} testID="life-oil-source" />
          </Card>
        </Pressable>),
    week: () => (f ? (
          <Section title="未來一週" icon="rain">
            {f.daily.filter((d) => d.date >= today).map((d) => (
              <View key={d.date} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: 6 }}>
                <Text style={[t.type.body, { color: t.c.ink2, width: 52 }]}>{d.date === today ? '今天' : `週${WEEKDAY_ZH[weekdayOfDate(d.date)]}`}</Text>
                <Icon name={WEATHER_ICON[weatherKind(d.code)]} size={20} color={t.c.ink2} label={weatherText(d.code)} />
                <Text style={[t.type.caption, { color: t.c.ink2, flex: 1 }]}>{Math.round(d.min)}–{Math.round(d.max)}°</Text>
                <View accessible accessibilityLabel={lifeA11y.rain(d.rainProb)} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, width: 56, justifyContent: 'flex-end' }}>
                  <Icon name={LIFE_STAT_ICON.rain} size={14} color={t.c.info} label={lifeA11y.rain(d.rainProb)} />
                  <Text style={[t.type.label, { color: t.c.info }]}>{d.rainProb}%</Text>
                </View>
              </View>
            ))}
            <SourceCredit ids={['weather']} at={w?.at} testID="life-week-source" />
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
        <ModuleHeader title="生活資訊" />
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
      </ScrollView>
      <LifeTipSheet tip={tip} forecast={f} onClose={() => setTip(null)} />
      <RecallSheet hit={recall} onClose={() => setRecall(null)} />
      {s ? <CardsSheet visible={customize} settings={s} tdx={tdxReady(life.tdx.rail) || tdxReady(life.tdx.bus)} onClose={() => setCustomize(false)} onSave={(next) => void saveLifeSettings(next)} /> : null}
    </SafeAreaView>
  );
}
