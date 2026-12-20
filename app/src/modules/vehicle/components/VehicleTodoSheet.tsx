import { RECORD_LABEL, todayTaipei, type RecordType } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, Notice } from '../../../components';
import { mutations } from '../../../data/mutations';
import { getRow } from '../../../data/sync';
import type { VehicleRow } from '../data';
import type { PlanRow } from '../../plans/data';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { SourceLink } from '../../inventory/components/TripDetailSheet';

/** 從車輛轉來的待辦（驗車、保養、續保…）：完成時可順便記支出（金額選填） */
export function VehicleTodoSheet({ todo, onClose, onDone }: { todo: { event: PlanRow; due: string } | null; onClose: () => void; onDone: (msg: string, undo: () => void) => void }) {
  const t = useTheme();
  const { sync, mutate, me } = useSession();
  const key = todo?.event.source?.id?.split(':').slice(1).join(':') ?? '';
  const guess: RecordType = /^policy/.test(key) ? 'Insurance' : /^service/.test(key) ? 'Service' : 'Tax';
  const [type, setType] = useState<RecordType>(guess);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!todo) return;
    setType(guess);
    setAmount('');
    setError(undefined);
  }, [todo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!todo) return null;
  const save = () => {
    const m = mutations.completeVehicleTodo(sync, todo.event, todo.due, { amount: amount ? Number(amount) : null, type, date: todayTaipei() }, me?.id ?? null);
    if (typeof m === 'string') return setError(m);
    const v = getRow<VehicleRow>(sync, 'vehicle', todo.event.source?.id?.split(':')[0] ?? '');
    const advanced = v && m.ops.some((o) => o.entity === 'vehicle');
    const prevDue = v?.inspectionDue ?? null;
    // 續保待辦：舊保單被標記已續保（復原時取消標記）
    const renewedOld = m.ops.find((o) => o.entity === 'vehiclePolicy' && o.kind === 'patch');
    mutate(m);
    const msg = amount ? `已完成「${todo.event.title}」，並記入家計簿「交通」` : `已完成「${todo.event.title}」`;
    onDone(renewedOld ? `已完成「${todo.event.title}」，已續保下一期` : advanced && v.inspectionEveryMonths !== 0 ? `${msg}，下次驗車已排好` : msg, () => mutate({ label: '復原', ops: [
      ...m.ops.filter((o) => o.kind === 'create').map((o) => ({ entity: o.entity, entityId: o.entityId, kind: 'delete' as const })),
      ...(advanced && !renewedOld ? mutations.undoInspection(v.id, prevDue).ops : []),
      ...(renewedOld ? [{ entity: 'vehiclePolicy', entityId: renewedOld.entityId, kind: 'patch' as const, fields: { renewedBy: null } }] : []),
    ] }));
    onClose();
  };
  return (
    <BottomSheet visible={!!todo} onClose={onClose} title={todo.event.title} testID="vtodo-sheet" footer={<Button label="完成" block onPress={save} testID="vtodo-save" />}>
      {todo.event.source ? <SourceLink source={todo.event.source} /> : null}
      {/^policy/.test(key) ? <Text style={[t.type.caption, { color: t.c.muted }]}>完成後自動續保下一期，到期前再提醒</Text> : null}
      <Text style={[t.type.label, { color: t.c.ink2 }]}>順便記支出（選填）</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {(['Service', 'Repair', 'Tax', 'Insurance'] as RecordType[]).map((k) => <Chip key={k} role="radio" label={RECORD_LABEL[k]} selected={type === k} onPress={() => setType(k)} />)}
      </View>
      <FormField label="金額" value={amount} onChangeText={(v) => { setAmount(v.replace(/\D/g, '')); setError(undefined); }} keyboardType="number-pad" placeholder={/^policy/.test(key) ? 'NT$ 新一期保費，不填就沿用上一期' : 'NT$，不填就只完成待辦'} testID="vtodo-amount" />
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
