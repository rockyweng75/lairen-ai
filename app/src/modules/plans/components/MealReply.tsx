import { MEAL_LABEL, MEAL_STATUS_LABEL, MEAL_TONIGHT, mealReplyState, todayTaipei, type Meal, type MealStatus } from '@home/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, useToast } from '../../../components';
import { mealSettingsOf } from '../meals';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';

/** 晚到時間的快速選項 */
export const LATE_TIMES = ['19:00', '19:30', '20:00', '20:30', '21:00'];

/** 吃／晚到／不吃的顏色（只用 tokens） */
export function useStatusTone() {
  const t = useTheme();
  return (s: MealStatus | null) =>
    s === 'Eat' ? { fg: t.c.inventoryStrong, bg: t.c.inventoryTint } : s === 'Late' ? { fg: t.c.cautionStrong, bg: t.c.cautionTint } : s === 'Skip' ? { fg: t.c.warning, bg: t.c.warningTint } : { fg: t.c.muted, bg: t.c.surfaceSubtle };
}

/** 一個狀態膠囊（回覆或顯示） */
export function StatusPill({ status, label, selected, onPress, testID }: { status: MealStatus; label?: string; selected: boolean; onPress?: () => void; testID?: string }) {
  const t = useTheme();
  const tone = useStatusTone()(status);
  return (
    <Pressable
      accessibilityRole={onPress ? 'radio' : undefined}
      accessibilityState={onPress ? { selected } : undefined}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={4}
      testID={testID}
      style={{ minHeight: 32, paddingHorizontal: t.space[3], justifyContent: 'center', borderRadius: t.radius.pill, borderWidth: 1, borderColor: selected ? tone.fg : t.c.border, backgroundColor: selected ? tone.bg : t.c.surface }}
    >
      <Text style={[t.type.caption, { color: selected ? tone.fg : t.c.muted, fontWeight: selected ? '700' : '500' }]}>{label ?? MEAL_STATUS_LABEL[status]}</Text>
    </Pressable>
  );
}

/**
 * 自己的回覆：吃／晚到（選時間）／不吃；寫入走 mutations.replyMeal，提示列可復原。
 * 截止後仍可改（通知掌廚者）；過了那天不能改。
 */
export function useMealReply() {
  const { sync, mutate, me } = useSession();
  const toast = useToast();
  const [late, setLate] = useState<{ date: string; meal: Meal; arriveAt: string; note: string } | null>(null);
  const [error, setError] = useState<string>();
  const send = (date: string, meal: Meal, status: MealStatus, arriveAt?: string | null, note?: string | null, aboveNav?: boolean) => {
    if (!me) return false;
    const now = Date.now();
    const today = todayTaipei(new Date(now));
    const m = mutations.replyMeal(sync, { date, meal, memberId: me.id, status, arriveAt, note }, now, today, me.id);
    if (typeof m === 'string') {
      toast.show({ aboveNav, message: m });
      return false;
    }
    mutate(m);
    const st = mealReplyState(date, mealSettingsOf(sync), now, today, meal);
    const when = date === today ? MEAL_TONIGHT[meal] : `${Number(date.slice(5, 7))}/${Number(date.slice(8))} ${MEAL_LABEL[meal]}`;
    toast.show({ aboveNav, message: `已回覆${when}${status === 'Late' ? `晚到 ${arriveAt}` : MEAL_STATUS_LABEL[status]}${st === 'afterCutoff' ? '・已通知掌廚' : ''}`, onUndo: async () => mutate(m.undo) });
    return true;
  };
  const reply = (date: string, meal: Meal, status: MealStatus, aboveNav?: boolean) => {
    if (status === 'Late') {
      setError(undefined);
      setLate({ date, meal, arriveAt: '20:00', note: '' });
      return;
    }
    send(date, meal, status, null, null, aboveNav);
  };
  const sheet = (
    <LateSheet
      value={late}
      error={error}
      onChange={setLate}
      onClose={() => setLate(null)}
      onSave={() => {
        if (!late) return;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(late.arriveAt)) return setError('時間格式應為 HH:MM，例如 20:30');
        if (send(late.date, late.meal, 'Late', late.arriveAt, late.note)) setLate(null);
      }}
    />
  );
  return { reply, sheet };
}

function LateSheet({ value, error, onChange, onClose, onSave }: { value: { date: string; meal: Meal; arriveAt: string; note: string } | null; error?: string; onChange: (v: { date: string; meal: Meal; arriveAt: string; note: string }) => void; onClose: () => void; onSave: () => void }) {
  const t = useTheme();
  return (
    <BottomSheet visible={!!value} onClose={onClose} title="晚到幾點？" testID="meal-late-sheet" footer={<Button label="回覆晚到" onPress={onSave} block testID="meal-late-save" />}>
      {value ? (
        <View style={{ gap: t.space[3] }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {LATE_TIMES.map((x) => <Chip key={x} role="radio" label={x} selected={value.arriveAt === x} onPress={() => onChange({ ...value, arriveAt: x })} testID={`meal-late-${x}`} />)}
          </View>
          <FormField label="其他時間" value={value.arriveAt} onChangeText={(v) => onChange({ ...value, arriveAt: v })} placeholder="20:45" error={error} testID="meal-late-time" />
          <FormField label="備註（選填）" value={value.note} onChangeText={(v) => onChange({ ...value, note: v })} placeholder="例：補習完回家" testID="meal-late-note" />
        </View>
      ) : null}
    </BottomSheet>
  );
}

/** 一列：吃／晚到／不吃（自己的可按） */
export function ReplyChips({ status, arriveAt, onPick, testID }: { status: MealStatus | null; arriveAt: string | null; onPick?: (s: MealStatus) => void; testID: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: t.space[1] }}>
      {(['Eat', 'Late', 'Skip'] as const).map((s) => (
        <StatusPill key={s} status={s} label={s === 'Late' && status === 'Late' && arriveAt ? arriveAt : undefined} selected={status === s} onPress={onPick ? () => onPick(s) : undefined} testID={`${testID}-${s}`} />
      ))}
    </View>
  );
}
