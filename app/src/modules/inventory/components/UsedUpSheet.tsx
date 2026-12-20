import { addDays, todayTaipei } from '@home/shared';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, DateField, isIsoDate } from '../../../components';
import { formatDate } from '../../../components/DateField';
import type { ItemView } from '../data';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';

/**
 * 用完再補登：用完 1 個基本單位或全部用完，日期可選今天、昨天、前天、一週前或自訂。
 * 寫入後回呼 onDone(訊息, 復原)。
 */
export function UsedUpSheet({ item, onClose, onDone }: { item: ItemView | null; onClose: () => void; onDone: (message: string, undo: () => void) => void }) {
  const t = useTheme();
  const { sync, mutate } = useSession();
  const today = todayTaipei();
  const [amount, setAmount] = useState<'one' | 'all'>('one');
  const [day, setDay] = useState(today);
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!item) return;
    setAmount(item.stock > 1 ? 'one' : 'all');
    setDay(today);
    setCustom(false);
    setError(undefined);
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!item) return null;

  const stock = Math.round(item.stock * 100) / 100;
  const opts: Array<['one' | 'all', string, string]> = [];
  if (item.stock > 1) opts.push(['one', `用完 1 ${item.baseUnit}`, `剩 ${Math.round((item.stock - 1) * 100) / 100} ${item.baseUnit}`]);
  opts.push(['all', '全部用完', `${stock} ${item.baseUnit}都用完，加入採購清單`]);
  const days: Array<[string, string]> = [[today, '今天'], [addDays(today, -1), '昨天'], [addDays(today, -2), '前天'], [addDays(today, -7), '一週前']];

  const save = () => {
    if (!isIsoDate(day)) return setError('日期格式不正確');
    if (day > today) return setError('日期不能晚於今天');
    const m = mutations.markUsedUp(sync, item, { amount, date: day });
    if (typeof m === 'string') return setError(m);
    mutate(m);
    const when = day === today ? '' : `（${formatDate(day)}）`;
    onDone(amount === 'all' ? `已補登「${item.name}」全部用完${when}，已加入採購清單` : `已補登「${item.name}」用完 1 ${item.baseUnit}${when}`, () => mutate(mutations.undoTransaction(sync, m.txId)));
    onClose();
  };

  const radio = (on: boolean) => ({ borderWidth: on ? 2 : 1, borderColor: on ? t.accent : t.c.fieldBorder, backgroundColor: on ? t.accentTint : t.c.surface });
  return (
    <BottomSheet visible={!!item} onClose={onClose} title={`${item.name}用完了`} testID="usedup-sheet" footer={<Button label="補登用完" block onPress={save} testID="usedup-save" />}>
      <View style={{ gap: t.space[2] }} accessibilityRole="radiogroup">
        {opts.map(([v, label, sub]) => (
          <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: amount === v }} onPress={() => setAmount(v)} testID={`usedup-${v}`}
            style={[{ borderRadius: t.radius.md, padding: t.space[3], gap: 2 }, radio(amount === v)]}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{label}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{sub}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>什麼時候用完的</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
        {days.map(([d, label]) => {
          const on = !custom && day === d;
          return (
            <Pressable key={d} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { setCustom(false); setDay(d); }} testID={`usedup-day-${label}`}
              style={[{ height: 36, paddingHorizontal: 14, borderRadius: t.radius.pill, justifyContent: 'center' }, radio(on)]}>
              <Text style={[t.type.control, { color: on ? t.accent : t.c.ink2 }]}>{label}（{Number(d.slice(5, 7))}/{Number(d.slice(8))}）</Text>
            </Pressable>
          );
        })}
        <Pressable accessibilityRole="radio" accessibilityState={{ checked: custom }} onPress={() => setCustom(true)} testID="usedup-day-custom"
          style={[{ height: 36, paddingHorizontal: 14, borderRadius: t.radius.pill, justifyContent: 'center' }, radio(custom)]}>
          <Text style={[t.type.control, { color: custom ? t.accent : t.c.ink2 }]}>其他日期</Text>
        </Pressable>
      </View>
      {custom ? <DateField label="用完日期" value={day} onChange={setDay} quick={false} testID="usedup-date" /> : null}
      {error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="usedup-error">{error}</Text> : null}
      <Text style={[t.type.caption, { color: t.c.muted }]}>平常不用記，用完了再補登。補登越多次，「推估用完」越準。</Text>
    </BottomSheet>
  );
}
