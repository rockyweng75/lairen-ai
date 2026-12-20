import { categoriesOf, categoryOn, fetchWeather, formatNtd, oilHistory, oilView, type FuelKey, type ModuleKey } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { lifeFetcher, loadLifeSettings, onLifeChange } from '../modules/life/data';
import { LOCKED_TEXT } from '../data/moduleLock';
import { moduleRoute } from '../data/modules';
import { useSession } from '../data/session';
import { ledgerCardOf, plansCardOf, vehicleCardOf } from '../data/todayPage';
import { useTheme } from '../theme';

type CardModule = 'ledger' | 'plans' | 'life' | 'vehicle';
const ORDER: CardModule[] = ['ledger', 'plans', 'life', 'vehicle'];
const NAME: Record<CardModule, string> = { ledger: '家計簿・本月', plans: '家庭計劃・今天', life: '生活資訊', vehicle: '車輛' };

interface Card { label: string; value: string; note: string }

/** 生活資訊卡：只讀快取（不發請求），天氣（目前溫度、今天降雨機率）與本週油價 */
function useLifeCard(on: boolean, today: string): Card | null {
  const [card, setCard] = useState<Card | null>(null);
  useEffect(() => {
    if (!on) { setCard(null); return; }
    let alive = true;
    const load = async () => {
      try {
        const settings = await loadLifeSettings();
        const home = settings.locations[0];
        // #64 關閉的分類（天氣、油價）摘要也不顯示
        const cats = categoriesOf(settings, true);
        const f = home && categoryOn(cats, 'weather') ? (await fetchWeather(lifeFetcher, home, 'cacheOnly'))?.data ?? null : null;
        const oil = categoryOn(cats, 'oil') ? oilView(await oilHistory(lifeFetcher), today) : null;
        const hourPrefix = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 13);
        const hour = f?.hourly.find((h) => h.time.slice(0, 13) === hourPrefix) ?? f?.hourly[0];
        const day = f?.daily.find((d) => d.date === today);
        const fuel: FuelKey = settings.fuel && settings.fuel !== 'diesel' ? settings.fuel : '95';
        const price = oil?.thisWeek?.prices[fuel];
        if (alive) setCard({
          label: home?.label ? `生活資訊・${home.label}` : NAME.life,
          value: hour ? `${Math.round(hour.temp)}°${day ? ` 降雨 ${day.rainProb}%` : ''}` : '天氣・車班・油價',
          note: price != null ? `本週 ${fuel} 無鉛 ${price}` : !categoryOn(cats, 'weather') && !categoryOn(cats, 'oil') ? '節氣・發票・停班停課' : home ? '尚未更新' : '還沒設定地區',
        });
      } catch {
        if (alive) setCard({ label: NAME.life, value: '天氣・車班・油價', note: '尚未更新' });
      }
    };
    void load();
    const off = onLifeChange(() => void load());
    return () => { alive = false; off(); };
  }, [on, today]);
  return card;
}

/**
 * 今天頁模組摘要卡（#63）：只顯示已開啟的模組（2 欄），點卡片進該模組。
 * 家計簿只算家庭共用＋自己的個人帳；上鎖且還沒解鎖的模組只寫「已上鎖」，不顯示金額或內容。
 */
export function TodaySummaryCards({ on, visible, today }: { on: (m: ModuleKey) => boolean; visible: (m: ModuleKey) => boolean; today: string }) {
  const t = useTheme();
  const router = useRouter();
  const { sync, me, openPersonal } = useSession();
  const show = (m: CardModule) => on(m) && visible(m);
  const life = useLifeCard(show('life'), today);
  const cards = useMemo(() => {
    const out: Partial<Record<CardModule, Card>> = {};
    if (show('ledger')) {
      const c = ledgerCardOf(sync, me?.id ?? null, openPersonal, today);
      out.ledger = { label: NAME.ledger, value: formatNtd(c.expense), note: c.remainingPct != null ? (c.remainingPct < 0 ? `預算超支 ${formatNtd(-c.remaining!)}` : `預算剩 ${c.remainingPct}%`) : '還沒設定預算' };
    }
    if (show('plans')) {
      const c = plansCardOf(sync, me?.id ?? null, today);
      out.plans = { label: NAME.plans, value: c.count ? `${c.count} 件待辦` : '沒有待辦', note: c.titles.length ? c.titles.join('、') : '今天很輕鬆' };
    }
    if (show('vehicle')) {
      const c = vehicleCardOf(sync, today);
      const n = c.next;
      out.vehicle = { label: NAME.vehicle, value: !c.count ? '還沒有車輛' : !n ? `${c.count} 台車` : n.daysLeft != null ? (n.daysLeft < 0 ? `${n.label}・逾期 ${-n.daysLeft} 天` : `${n.label}・還有 ${n.daysLeft} 天`) : `${n.label}・剩 ${n.kmLeft} km`, note: n ? n.vehicle : '新增保養項目後會提醒' };
    }
    return out;
  }, [sync, me?.id, openPersonal, today, on, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  if (life) cards.life = life;
  const list = ORDER.filter((m) => on(m));
  if (!list.length) return null;
  const tint: Record<CardModule, string> = { ledger: t.c.ledgerTint, plans: t.c.plansTint, life: t.c.lifeTint, vehicle: t.c.vehicleTint };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} testID="today-cards">
      {list.map((m) => {
        const c = visible(m) ? cards[m] : { label: NAME[m], value: LOCKED_TEXT, note: '解鎖後顯示' };
        return (
          <Pressable key={m} accessibilityRole="button" accessibilityLabel={`${c?.label ?? NAME[m]}，${c?.value ?? ''}`} onPress={() => router.push(moduleRoute(m) as never)} testID={`today-card-${m}`}
            style={{ flexBasis: '48%', flexGrow: 1, backgroundColor: tint[m], borderRadius: t.radius.lg, padding: t.space[3], gap: 2 }}>
            <Text style={[t.type.caption, { color: t.c.ink2 }]} numberOfLines={1}>{c?.label ?? NAME[m]}</Text>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{c?.value ?? '…'}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{c?.note ?? ''}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
