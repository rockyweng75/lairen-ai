import { formatNtd, PERIOD_LABEL, periodText, type Period, type PeriodKind } from '@home/shared';
import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { Chip } from './Chip';
import { DateField, isIsoDate } from './DateField';
import { useToday } from '../data/today';

/** 網頁版可以吸頂；手機版捲動時跟著走 */
const sticky = Platform.OS === 'web' ? ({ position: 'sticky', top: 0, zIndex: 1 } as unknown as object) : null;

/** 月份標題：月份＋筆數（＋金額），網頁版吸頂 */
export function MonthHeader({ label, count, total, background, testID }: { label: string; count: number; total?: number | null; background?: string; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: t.space[1], backgroundColor: background ?? t.c.bg }, sticky]}>
      <Text style={[t.type.label, { color: t.accent }]}>{label}</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{count} 筆{total != null ? `・${formatNtd(total)}` : ''}</Text>
    </View>
  );
}

/** 日期標題：今天・11/17（二）＋筆數；color 可改日期顏色（家庭計劃清單的假日） */
export function DayHeader({ label, count, color, testID }: { label: string; count: number; color?: string; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: t.space[1] }}>
      <Text style={[t.type.bodyStrong, { color: color ?? t.c.ink2 }]}>{label}</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{count} 筆</Text>
    </View>
  );
}

const KINDS: PeriodKind[] = ['all', 'week', 'month', 'lastMonth', 'custom'];

/** 期間篩選：全部、本週、本月、上個月、自訂期間（BottomSheet 選起訖日） */
export function PeriodFilter({ value, onChange, testID = 'period' }: { value: Period; onChange: (p: Period) => void; testID?: string }) {
  const t = useTheme();
  const today = useToday();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(value.from ?? `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(value.to ?? today);
  const bad = !isIsoDate(from) || !isIsoDate(to);
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }} accessibilityRole="radiogroup">
        {KINDS.map((k) => (
          <Chip
            key={k}
            role="radio"
            label={k === 'custom' && value.kind === 'custom' ? periodText(value, today) : PERIOD_LABEL[k]}
            selected={value.kind === k}
            onPress={() => (k === 'custom' ? setOpen(true) : onChange({ kind: k }))}
            testID={`${testID}-${k}`}
          />
        ))}
      </ScrollView>
      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="自訂期間"
        testID={`${testID}-sheet`}
        footer={<Button label="套用" block disabled={bad} onPress={() => { onChange({ kind: 'custom', from, to }); setOpen(false); }} testID={`${testID}-apply`} />}
      >
        <DateField label="開始日期" value={from} onChange={setFrom} quick={false} error={from && !isIsoDate(from) ? '日期格式：2026-11-01' : undefined} testID={`${testID}-from`} />
        <DateField label="結束日期" value={to} onChange={setTo} error={to && !isIsoDate(to) ? '日期格式：2026-11-30' : undefined} testID={`${testID}-to`} />
        {!bad && from > to ? <Text style={[t.type.caption, { color: t.c.muted }]}>開始晚於結束，會自動對調。</Text> : null}
      </BottomSheet>
    </>
  );
}
