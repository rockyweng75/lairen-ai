import type { PetParts } from '@home/shared';
import { forwardRef, type ComponentRef } from 'react';
import { Text, View } from 'react-native';
import { Card, Icon } from '../../../components';
import { useTheme } from '../../../theme';
import { PetThumb, type PetLook } from './PetCard';
import { PET_DIARY_STICKERS, type PetDiaryDay, type PetDiaryMonth, type PetDiarySticker } from './places';

const n = (x: number) => x.toLocaleString('en-US');
const dateLabel = (d: string) => `${Number(d.slice(0, 4))} 年 ${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`;

function Stickers({ list }: { list: readonly PetDiarySticker[] }) {
  const t = useTheme();
  if (!list.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1] }}>
      {list.map((s) => (
        <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1], backgroundColor: t.accentTint, borderRadius: t.radius.pill, paddingHorizontal: t.space[2], paddingVertical: t.space[1] }} testID={`pet-diary-sticker-${s}`}>
          <Icon name="star" size={14} color={t.accent} />
          <Text style={[t.type.caption, { color: t.accent }]}>{PET_DIARY_STICKERS[s]}</Text>
        </View>
      ))}
    </View>
  );
}

/** 這次散步的數字（沒有就不顯示） */
const stats = (d: { steps: number; minutes: number; balls: number; distance?: string }) =>
  [d.steps ? `${n(d.steps)} 步` : '', d.distance ?? '', d.minutes ? `${d.minutes} 分鐘` : '', d.balls ? `撿球 ${d.balls} 次` : ''].filter(Boolean);

/** distance：issue 284 距離（已格式化，例：約 2.5 公里） */
export interface PetDiaryCardData { date: string; place: string; steps: number; minutes: number; balls: number; distance?: string; stickers: PetDiarySticker[] }

/**
 * 散步日記卡（issue 202）：散步結束時顯示，可存成圖片。
 * 圖上只有日期、鄉鎮區與數字，不放座標與地圖。
 */
export const PetDiaryCard = forwardRef<ComponentRef<typeof View>, { data: PetDiaryCardData; petName: string; parts: PetParts; look: PetLook; stage: number }>(
  function PetDiaryCard({ data, petName, parts, look, stage }, ref) {
    const t = useTheme();
    return (
      <View ref={ref} collapsable={false} style={{ backgroundColor: t.c.surface, borderRadius: t.radius.xl, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[2], alignItems: 'center' }} testID="pet-diary-card">
        <Text style={[t.type.caption, { color: t.c.muted }]}>{dateLabel(data.date)}</Text>
        <Text style={[t.type.title, { color: t.c.ink }]}>和{petName}去散步</Text>
        <PetThumb id="diary" parts={parts} look={look} stage={stage} size={120} emote />
        {data.place ? <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="pet-diary-place">{data.place}</Text> : null}
        <Text style={[t.type.body, { color: t.c.ink2 }]}>{stats(data).join('・')}</Text>
        <Stickers list={data.stickers} />
      </View>
    );
  },
);

/** 寵物頁的散步日記：依月份分組，同一天去過的地方合併 */
export function PetDiaryList({ months, bare }: { months: readonly PetDiaryMonth[]; /** 放在收合區塊裡：不包卡片、不重複標題 */ bare?: boolean }) {
  const t = useTheme();
  if (!months.length) return null;
  const body = months.map((m) => (
    <View key={m.month} style={{ gap: t.space[2] }}>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{Number(m.month.slice(0, 4))} 年 {Number(m.month.slice(5, 7))} 月</Text>
      {m.days.map((d: PetDiaryDay) => (
        <View key={d.date} style={{ gap: t.space[1] }} testID={`pet-diary-${d.date}`}>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{Number(d.date.slice(5, 7))}/{Number(d.date.slice(8, 10))}</Text>
            <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{d.places.join('、')}</Text>
          </View>
          {stats(d).length ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>{stats(d).join('・')}</Text> : null}
          <Stickers list={d.stickers} />
        </View>
      ))}
    </View>
  ));
  if (bare) return <View style={{ gap: t.space[2] }} testID="pet-diary">{body}</View>;
  return (
    <Card testID="pet-diary">
      <Text style={[t.type.label, { color: t.c.ink2 }]}>散步日記</Text>
      {body}
    </Card>
  );
}
