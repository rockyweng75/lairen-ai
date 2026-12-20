import { shiftDate, WEEKDAY_ZH, weekdayOfDate, type Forecast, type LifeTip, type PlanEventLike } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, Notice, useToast } from '../../../components';
import { mutations, type Mutation } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { getRow, liveRows } from '../../../data/sync';
import type { BookingRow, VehicleRow } from '../../vehicle/data';
import type { ShoppingRow } from '../../ledger/data';
import { useTheme } from '../../../theme';

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEKDAY_ZH[weekdayOfDate(d)]}）`;

/**
 * 「和你家有關」提醒的確認面板：生活資訊只給建議，按「確認」才透過 mutations 寫入，提示列可復原。
 * 改期可選其他日子（降雨 < 60% 的日子排前面）；加採購清單可取消勾選；已在清單上的略過。
 */
export function LifeTipSheet({ tip, forecast, onClose }: { tip: LifeTip | null; forecast: Forecast | null; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const [date, setDate] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    if (tip?.action.type === 'reschedule') setDate(tip.action.suggest ?? shiftDate(tip.action.event.date, 1));
    if (tip?.action.type === 'addShopping') setPicked(new Set(tip.action.items.map((i) => i.name)));
  }, [tip]);

  const options = useMemo(() => {
    if (tip?.action.type !== 'reschedule') return [];
    const from = tip.action.event.date;
    // 沒有預報時列出之後 7 天（不標降雨）
    if (!forecast) return Array.from({ length: 7 }, (_, i) => ({ date: shiftDate(from, i + 1), rain: null as number | null }));
    return forecast.daily.filter((d) => d.date > from).map((d) => ({ date: d.date, rain: d.rainProb as number | null }));
  }, [tip, forecast]);

  if (!tip) return <BottomSheet visible={false} onClose={onClose} title=""><View /></BottomSheet>;
  const a = tip.action;

  const done = (m: (Mutation & { undo?: Mutation }) | string, message?: string) => {
    if (typeof m === 'string') { setError(m); return; }
    mutate(m);
    onClose();
    toast.show({ message: message ?? `已${m.label}`, onUndo: m.undo ? async () => mutate(m.undo!) : undefined });
  };

  const confirm = () => {
    if (a.type === 'reschedule') {
      if (!date) { setError('請選擇日期'); return; }
      if (a.event.kind === 'booking') {
        const b = getRow<BookingRow>(sync, 'vehicleBooking', a.event.id);
        if (!b || b.isDeleted) { setError('找不到這筆預約'); return; }
        const members = new Map(liveRows<{ id: string; displayName: string }>(sync, 'member').map((x) => [x.id, x.displayName]));
        const vs = new Map(liveRows<VehicleRow>(sync, 'vehicle').map((x) => [x.id, x.name]));
        done(mutations.rescheduleBooking(sync, b, date, { member: (id) => members.get(id) ?? '家人', vehicle: (id) => vs.get(id) ?? '車輛' }), `已改到 ${md(date)}`);
        return;
      }
      const e = getRow<PlanEventLike & { isDeleted: boolean }>(sync, 'planEvent', a.event.id);
      if (!e || e.isDeleted) { setError('找不到這個安排'); return; }
      const occurrence = (a.event as { occurrence?: string }).occurrence ?? a.event.date;
      done(mutations.reschedulePlan(e, occurrence, date), `已改到 ${md(date)}`);
      return;
    }
    if (a.type === 'addTodo') {
      const m = mutations.savePlan(null, { kind: 'Todo', title: a.title, startDate: a.date, endDate: null, allDay: !a.time, startTime: a.time ?? null, repeat: 'None', remind: a.time ? 'OnTime' : 'None', assignees: [] });
      if (typeof m === 'string') { setError(m); return; }
      done({ ...m, undo: mutations.deletePlan(m.ids!.id) }, `已加入待辦「${a.title}」`);
      return;
    }
    if (a.type === 'addShopping') {
      const pending = liveRows<ShoppingRow>(sync, 'shopping').filter((r) => r.status === 'Pending');
      const ops = a.items
        .filter((i) => picked.has(i.name) && !pending.some((r) => (i.itemId ? r.itemId === i.itemId : r.name === i.name)))
        .flatMap((i) => mutations.addShopping({ itemId: i.itemId, name: i.name, quantity: 1, unit: i.unit }).ops);
      if (!ops.length) { setError('選的都已在採購清單上'); return; }
      done({ label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => ({ entity: 'shopping', entityId: o.entityId, kind: 'delete' as const })) } }, `已加入 ${ops.length} 項到採購清單`);
    }
  };

  const confirmLabel = a.type === 'reschedule' ? (date ? `改到 ${md(date)}` : '改期') : a.type === 'addTodo' ? '加入待辦' : a.type === 'addShopping' ? `加進採購清單（${picked.size} 項）` : '知道了';

  return (
    <BottomSheet visible onClose={onClose} title={tip.title} testID="life-tip-sheet" footer={<Button label={confirmLabel} block onPress={confirm} disabled={a.type === 'addShopping' && !picked.size} testID="life-tip-confirm" />}>
      <Text style={[t.type.body, { color: t.c.ink2 }]}>{tip.body}</Text>
      {a.type === 'reschedule' ? (
        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.label, { color: t.c.muted }]}>{forecast ? '改到哪一天（百分比為降雨機率）' : '改到哪一天'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {options.map((o) => <Chip key={o.date} role="radio" label={o.rain === null ? md(o.date) : `${md(o.date)} ${o.rain}%`} selected={date === o.date} onPress={() => setDate(o.date)} testID={`life-day-${o.date}`} />)}
          </View>
          {a.event.kind === 'plan' || a.event.kind === 'shopping' ? <Text style={[t.type.caption, { color: t.c.muted }]}>重複的安排只改這一次。</Text> : null}
        </View>
      ) : null}
      {a.type === 'addShopping' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {a.items.map((i) => <Chip key={i.name} label={i.name} icon={picked.has(i.name) ? 'checked' : 'unchecked'} selected={picked.has(i.name)} onPress={() => setPicked((p) => { const n = new Set(p); if (n.has(i.name)) n.delete(i.name); else n.add(i.name); return n; })} testID={`life-supply-${i.name}`} />)}
        </View>
      ) : null}
      {a.type === 'addTodo' ? <Text style={[t.type.caption, { color: t.c.muted }]}>會在家庭計劃 {md(a.date)}{a.time ? ` ${a.time}` : ''} 加一個待辦{a.time ? '，時間到會提醒' : ''}。</Text> : null}
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
