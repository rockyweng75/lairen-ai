import { addDays } from '@home/shared';
import { Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Chip } from './Chip';
import { FormField } from './FormField';
import { useToday } from '../data/today';

const QUICK: Array<{ label: string; days: number }> = [
  { label: '1 週後', days: 7 },
  { label: '1 個月', days: 30 },
  { label: '3 個月', days: 90 },
  { label: '半年', days: 182 },
  { label: '1 年', days: 365 },
];

export const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** 日期欄位：直接輸入 YYYY-MM-DD，或點常用區間；可留空 */
export function DateField({ label, value, onChange, error, hint, quick = true, testID }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; quick?: boolean; testID?: string }) {
  const t = useTheme();
  const today = useToday();
  return (
    <View style={{ gap: t.space[2] }}>
      <FormField label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} error={error} hint={hint} testID={testID} />
      {quick ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {QUICK.map((q) => {
            const v = addDays(today, q.days);
            return <Chip key={q.label} label={q.label} selected={value === v} onPress={() => onChange(v)} />;
          })}
        </View>
      ) : null}
      {value && isIsoDate(value) ? <Text style={[t.type.caption, { color: t.c.muted }]}>{formatDate(value)}</Text> : null}
    </View>
  );
}

/** 2027-04-30 → 2027 年 4 月 */
export const formatMonth = (iso: string) => `${Number(iso.slice(0, 4))} 年 ${Number(iso.slice(5, 7))} 月`;

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
/** 2026-11-13 → 2026/11/13（五） */
export function formatDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEK[d.getUTCDay()]}）`;
}
