import { LinkedContacts } from '../../../features/contacts/LinkedContacts';
import { parsePrep, REMIND_LABEL, REMIND_MINUTES, REPEAT_LABEL, type PlanEventLike, type PlanKind, type Remind, type Repeat } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, DateField, FormField, SegmentedControl, useToast, Toggle } from '../../../components';
import { isModuleOn } from '../../../data/modules';
import { sharedVehicles } from '../../vehicle/data';
import { useRouter } from 'expo-router';
import { SourceLink } from '../../inventory/components/TripDetailSheet';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { liveRows } from '../../../data/sync';
import { useTheme } from '../../../theme';

/** 新增／編輯行程或待辦；編輯重複項套用到全部 */
export function PlanSheet({ visible, onClose, editing, kind: initialKind = 'Event', date, onSaved }: { visible: boolean; onClose: () => void; editing: PlanEventLike | null; kind?: PlanKind; date: string; onSaved: (msg: string) => void }) {
  const t = useTheme();
  const { sync, mutate } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [prepText, setPrepText] = useState('');
  const members = liveRows<{ id: string; displayName: string }>(sync, 'member');
  const [f, setF] = useState<Omit<PlanEventLike, 'id'>>({ kind: initialKind, title: '', startDate: date, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] });
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    setError(undefined);
    setF(editing ? { ...editing } : { kind: initialKind, title: '', startDate: date, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] });
    setPrepText((editing?.prep ?? []).join('、'));
  }, [visible, editing, initialKind, date]);
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setError(undefined); };

  const save = () => {
    const prep = f.kind === 'Event' ? parsePrep(prepText) : [];
    const m = mutations.savePlan(editing, { ...f, prep: prep.length ? prep : f.prep ? [] : undefined });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    onSaved(editing ? `已更新「${f.title.trim()}」${editing.repeat !== 'None' ? '（套用到所有重複）' : ''}` : `已新增${f.kind === 'Todo' ? '待辦' : '行程'}「${f.title.trim()}」`);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={editing ? '編輯' : f.kind === 'Todo' ? '新增待辦' : '新增行程'} testID="plan-sheet" footer={<Button label="儲存" block onPress={save} testID="plan-save" />}>
      {!editing ? <SegmentedControl value={f.kind} onChange={(v) => set({ kind: v, endDate: null })} options={[{ value: 'Event', label: '行程' }, { value: 'Todo', label: '待辦' }]} testID="plan-kind" /> : null}
      <FormField label="標題" value={f.title} onChangeText={(v) => set({ title: v })} placeholder={f.kind === 'Todo' ? '例：繳電費' : '例：家庭聚餐'} error={error} testID="plan-title" />
      <DateField label={f.kind === 'Todo' ? '到期日' : '開始日'} value={f.startDate} onChange={(v) => set({ startDate: v })} quick={false} testID="plan-start" />
      {f.kind === 'Event' && f.repeat === 'None' ? <DateField label="結束日（多天行程，選填）" value={f.endDate ?? ''} onChange={(v) => set({ endDate: v || null })} quick={false} testID="plan-end" /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
        <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>整天</Text>
        <Toggle value={f.allDay} onValueChange={(v) => set({ allDay: v, startTime: v ? null : '09:00' })} accessibilityLabel="整天" />
      </View>
      {!f.allDay ? <FormField label="時間" value={f.startTime ?? ''} onChangeText={(v) => set({ startTime: v })} placeholder="HH:MM" maxLength={5} testID="plan-time" /> : null}
      <Text style={[t.type.label, { color: t.c.ink2 }]}>重複</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => <Chip key={r} role="radio" label={REPEAT_LABEL[r]} selected={f.repeat === r} onPress={() => set({ repeat: r, endDate: r === 'None' ? f.endDate : null })} testID={`plan-repeat-${r}`} />)}
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>提醒</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {(Object.keys(REMIND_LABEL) as Remind[]).map((r) => <Chip key={r} role="radio" label={REMIND_LABEL[r]} selected={f.remind === r} onPress={() => set({ remind: r })} testID={`plan-remind-${r}`} />)}
      </View>
      {f.remind === 'Min30' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {REMIND_MINUTES.map((m) => <Chip key={m} role="radio" label={`${m} 分鐘`} selected={(f.remindMinutes ?? 30) === m} onPress={() => set({ remindMinutes: m })} testID={`plan-remind-min-${m}`} />)}
        </View>
      ) : null}
      {f.remind !== 'None' && f.allDay && (f.remind === 'OnTime' || f.remind === 'Min30' || f.remind === 'Day1') ? <Text style={[t.type.caption, { color: t.c.muted }]}>整天的項目會在你的每日摘要時間提醒</Text> : null}
      {f.kind === 'Event' ? <FormField label="要準備的東西（選填，用頓號分隔）" value={prepText} onChangeText={setPrepText} placeholder="例：木炭、烤肉醬、紙盤" testID="plan-prep" /> : null}
      {editing && f.kind === 'Event' && isModuleOn(sync, 'inventory') && parsePrep(prepText).length ? (
        <Button icon="shopping" label="把要準備的東西加進採購清單" variant="outline" size="md" testID="plan-prep-shopping" onPress={() => {
          const m = mutations.prepToShopping(sync, { ...editing, prep: parsePrep(prepText) });
          if (typeof m === 'string') return toast.show({ message: m });
          mutate(m);
          toast.show({ message: `已把 ${m.ops.length} 項加進採購清單`, onUndo: async () => mutate(m.undo) });
        }} />
      ) : null}
      {f.kind === 'Event' && isModuleOn(sync, 'vehicle') && sharedVehicles(sync).length ? (
        <Button icon="car" label="這個行程要用車：預約用車" variant="outline" size="md" testID="plan-book-car" onPress={() => {
          onClose();
          router.push(`/vehicle/booking?action=book&date=${f.startDate}&time=${f.allDay ? '09:00' : f.startTime ?? '09:00'}` as never);
        }} />
      ) : null}
      {editing?.source ? <SourceLink source={editing.source} /> : null}
      <Text style={[t.type.label, { color: t.c.ink2 }]}>誰的（不選＝全家）</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {members.map((m) => (
          <Chip key={m.id} label={m.displayName} selected={f.assignees.includes(m.id)} onPress={() => set({ assignees: f.assignees.includes(m.id) ? f.assignees.filter((x) => x !== m.id) : [...f.assignees, m.id] })} testID={`plan-assignee-${m.displayName}`} />
        ))}
      </View>
      {editing && (editing as { id?: string }).id ? <LinkedContacts type="plan" id={(editing as { id: string }).id} /> : null}
    </BottomSheet>
  );
}
