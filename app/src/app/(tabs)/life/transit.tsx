import {
  addDays, BUS_POLL_MS, nextDepartures, pollBuses, stationName, suggestLeave, taipeiTime, todayTaipei,
  type BusEta, type LifeResult, type LifeRail, type PlanEventLike,
} from '@home/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { AppState, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, Button, Card, Chip, EmptyState, ModuleHeader, Notice, Section, useToast } from '../../../components';
import { useLife } from '../../../features/useLife';
import { lifeErrorText, lifeFetcher } from '../../../data/life';
import { kindState } from '../../../data/lifeRefresh';
import { mutations } from '../../../data/mutations';
import { itemsInRange } from '../../../data/plans';
import { useSession } from '../../../data/session';
import { SourceCredit } from '../../../features/SourceCredit';
import { useTheme } from '../../../theme';

const railLabel = (r: LifeRail) => `${r.kind === 'TRA' ? '台鐵' : '高鐵'}・${stationName(r.kind, r.from)} → ${stationName(r.kind, r.to)}`;

/**
 * 生活資訊・車班：常用台鐵／高鐵路線（依時刻表的下一班）、常用公車站牌（有 BYOK 才顯示即時到站，
 * 只在畫面開著且 App 在前景時每 30 秒更新，離開立即停止）、行程建議出門時間（可設提醒）。
 */
export default function LifeTransit() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, mutate } = useSession();
  const life = useLife();
  const [bus, setBus] = useState<Record<string, LifeResult<BusEta[]>>>({});
  const [route, setRoute] = useState<Record<string, string>>({});
  const s = life.settings;
  const busAccess = life.tdx.bus;
  const busBlocked = busAccess && 'blocked' in busAccess ? busAccess.blocked : null;
  const hasKeys = !busBlocked;
  const now = Date.now();
  const hhmm = taipeiTime(now);
  const today = todayTaipei();

  // 公車到站：只在畫面聚焦且前景時輪詢
  useFocusEffect(useCallback(() => {
    if (!s || !hasKeys || !life.on || !s.buses.length) return undefined;
    let active = AppState.currentState === 'active';
    const tick = async () => {
      if (!active) return;
      const r = await pollBuses(lifeFetcher, s, life.keys, Date.now(), 'auto', busAccess);
      setBus(r);
    };
    void tick();
    const timer = setInterval(() => void tick(), BUS_POLL_MS);
    const sub = AppState.addEventListener('change', (st) => { active = st === 'active'; if (active) void tick(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [s, hasKeys, life.on, life.keys, busAccess]));

  // 今天、明天有時間的行程（建議出門時間）
  const trips = useMemo(() => itemsInRange(sync, today, addDays(today, 1), null).filter((x) => x.event.kind === 'Event' && !x.event.allDay && x.event.startTime && (x.date > today || x.event.startTime > hhmm)), [sync, today, hhmm]);

  const setRemind = (e: PlanEventLike, date: string, leave: string) => {
    const [h1, m1] = e.startTime!.split(':').map(Number);
    const [h2, m2] = leave.split(':').map(Number);
    const minutes = h1 * 60 + m1 - (h2 * 60 + m2);
    if (minutes < 1 || minutes > 1440) { toast.show({ message: '出門時間太早，無法設提醒' }); return; }
    const { id: _id, ...fields } = e;
    const m = mutations.savePlan(e, { ...fields, remind: 'Min30', remindMinutes: minutes });
    if (typeof m === 'string') { toast.show({ message: m }); return; }
    const undo = mutations.savePlan(e, { ...fields, remindMinutes: e.remindMinutes ?? null });
    mutate(m);
    toast.show({ message: `已設提醒：${date === today ? '今天' : '明天'} ${leave} 出門`, onUndo: typeof undo === 'string' ? undefined : async () => mutate(undo) });
  };

  if (!s) return <SafeAreaView style={{ flex: 1, backgroundColor: t.c.lifeBg }} />;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }}
        refreshControl={<RefreshControl refreshing={life.busy} onRefresh={() => void life.refresh('manual')} tintColor={t.accent} />} testID="life-transit">
        <ModuleHeader title="車班" />
        {!s.rails.length && !s.buses.length ? <EmptyState icon="train" text="還沒有常用路線。到「設定」新增台鐵、高鐵路線或公車站牌。" actionLabel="新增常用車班" onAction={() => router.push('/life/settings?tab=transit' as never)} testID="transit-empty" /> : null}

        {s.rails.map((r) => {
          const res = life.rails[r.id];
          const next = res?.data ? nextDepartures(res.data, hhmm, 3) : [];
          return (
            <Section key={r.id} title={railLabel(r)} icon="train" right={res?.at ? <Text style={[t.type.caption, { color: t.c.muted }]}>依時刻表</Text> : null} testID={`rail-${r.id}`}>
              {res?.error ? <Notice text={lifeErrorText(res.error)} tone="info" /> : null}
              {next.length ? next.map((d) => (
                <View key={d.trainNo + d.dep} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: 6 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{d.dep}</Text>
                  <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>{d.type} {d.trainNo}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{d.arr} 到</Text>
                </View>
              )) : <Text style={[t.type.caption, { color: t.c.muted }]}>{res?.data ? '今天沒有下一班了' : life.busy || kindState(life.jobs, 'rail', `rail:${r.id}`)?.state === 'loading' ? '更新中…' : '還沒有時刻表，下拉更新'}</Text>}
            </Section>
          );
        })}

        {s.buses.map((b) => {
          const res = bus[b.id];
          return (
            <Section key={b.id} title={b.name} icon="bus" right={res?.at ? <Text style={[t.type.caption, { color: t.c.muted }]}>{taipeiTime(res.at)} 更新</Text> : null} testID={`bus-${b.id}`}>
              {busBlocked ? <Text style={[t.type.caption, { color: t.c.muted }]}>{lifeErrorText(busBlocked)}</Text>
                : res?.error ? <Notice text={lifeErrorText(res.error)} tone="info" />
                : res?.data?.length ? res.data.slice(0, 6).map((e, i) => (
                  <View key={`${e.route}-${e.direction}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: 4 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{e.route}</Text>
                    <Badge label={e.label} tone={e.minutes !== null && e.minutes <= 3 ? 'warning' : e.minutes !== null ? 'ok' : 'neutral'} />
                  </View>
                )) : <Text style={[t.type.caption, { color: t.c.muted }]}>查詢中…</Text>}
            </Section>
          );
        })}

        {trips.length && s.rails.length ? (
          <Section title="行程的出發時間" icon="calendar" testID="life-trips">
            {trips.map((x) => {
              const key = `${x.event.id}:${x.date}`;
              const rid = route[key];
              const r = s.rails.find((y) => y.id === rid);
              const list = r ? life.rails[r.id]?.data ?? [] : [];
              const sug = r ? suggestLeave(list, x.event.startTime!) : null;
              return (
                <Card key={key} style={{ gap: t.space[2] }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{x.date === today ? '今天' : '明天'} {x.event.startTime} {x.event.title}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                    {s.rails.map((y) => <Chip key={y.id} role="radio" label={railLabel(y)} selected={rid === y.id} onPress={() => setRoute((p) => ({ ...p, [key]: y.id }))} />)}
                  </View>
                  {r ? (sug ? (
                    <View style={{ gap: t.space[2] }}>
                      <Text style={[t.type.body, { color: t.c.ink2 }]}>建議搭 {sug.train.dep} {sug.train.type} {sug.train.trainNo}（{sug.train.arr} 到）→ {sug.leave} 前出門{x.date !== today ? '（依今天時刻表推估）' : ''}</Text>
                      <Button label="設出門提醒" size="sm" variant="outline" onPress={() => setRemind(x.event, x.date, sug.leave)} testID={`trip-remind-${x.event.id}`} />
                    </View>
                  ) : <Text style={[t.type.caption, { color: t.c.muted }]}>這條路線沒有能準時到的班次</Text>) : null}
                </Card>
              );
            })}
          </Section>
        ) : null}
        <Text style={[t.type.micro, { color: t.c.muted }]}>站牌、路線只存在這支手機；查詢時只送站牌與路線代碼，不送你的位置。</Text>
        <SourceCredit ids={['tdxTimetable', 'tdxBus']} testID="transit-source" />
      </ScrollView>
    </SafeAreaView>
  );
}
