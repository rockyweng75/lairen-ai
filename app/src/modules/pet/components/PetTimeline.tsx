import type { PetTimelineDay } from '@home/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card } from '../../../components';
import { useTheme } from '../../../theme';

/** 照顧時間軸（issue 205）：今天誰照顧了牠；可展開看最近 7 天 */
export function PetTimelineCard({ days, today, nameOf, bare }: { days: readonly PetTimelineDay[]; today: string; nameOf: (id: string | null) => string; /** 放在收合區塊裡：不包卡片、不重複標題 */ bare?: boolean }) {
  const t = useTheme();
  const [more, setMore] = useState(false);
  const todays = days[0]?.date === today ? days[0] : null;
  const shown = more ? days : todays ? [todays] : [];
  const older = days.length - (todays ? 1 : 0);
  const body = (
    <>
      {!todays && !more ? <Text style={[t.type.caption, { color: t.c.muted }]}>今天還沒有人照顧</Text> : null}
      {shown.map((d) => (
        <View key={d.date} style={{ gap: t.space[1] }}>
          {more ? <Text style={[t.type.caption, { color: t.c.muted }]}>{d.date === today ? '今天' : `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8, 10))}`}</Text> : null}
          {d.rows.map((r) => (
            <View key={r.at + r.text} style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Text style={[t.type.caption, { color: t.c.muted, width: 44 }]}>{r.time}</Text>
              <Text style={[t.type.caption, { color: t.c.ink, flex: 1 }]}>{nameOf(r.by)} {r.text}</Text>
            </View>
          ))}
        </View>
      ))}
      {older > 0 ? <Button label={more ? '只看今天' : '看前幾天'} variant="outline" size="sm" onPress={() => setMore(!more)} testID="pet-timeline-more" /> : null}
    </>
  );
  if (bare) return <View style={{ gap: t.space[2] }} testID="pet-timeline">{body}</View>;
  return (
    <Card testID="pet-timeline">
      <Text style={[t.type.label, { color: t.c.ink2 }]}>照顧紀錄</Text>
      {body}
    </Card>
  );
}
