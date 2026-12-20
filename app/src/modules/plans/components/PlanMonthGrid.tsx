import { dayInfo, layoutWeek, monthGrid, type CalEntry, type CalSegment, type OfficeCalendar } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { formatDate } from '../../../components/DateField';
import { useTheme, type Theme } from '../../../theme';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const ROWS = 2;

/** 顏色分類 → [主色, 淡底]：行程模組主色、待辦 info、來源模組色（預約採購、車輛預約） */
export function toneColors(t: Theme, tone: string): [string, string] {
  if (tone === 'todo') return [t.c.info, t.c.infoTint];
  const c = t.c as unknown as Record<string, string>;
  if (tone !== 'event' && c[tone] && c[`${tone}Tint`]) return [c[tone], c[`${tone}Tint`]];
  return [t.accent, t.accentTint];
}

export interface PlanMonthGridProps {
  month: string;
  today: string;
  selected: string;
  entries: CalEntry[];
  cal: OfficeCalendar | null;
  /** 停班停課公告的日期 */
  suspension: Set<string>;
  onSelect: (date: string) => void;
  /** 長按格子：新增那天的行程 */
  onLongPress: (date: string) => void;
}

/**
 * 單天項目：來源色淡底＋來源色字；多天行程：來源色實心跨格色條＋on-accent 字。
 * 月曆格子（#83）：每格日期、假日名稱／補班／停班課、最多 2 條項目（多天行程跨格色條）＋「+N」。
 * 放假日（週末、國定、彈性放假）日期用假日色、格子淡底；補班日用一般顏色＋「補班」。
 * 格子高度依寬度調整：放不下 4 個字時單天項目改兩行。
 */
export function PlanMonthGrid({ month, today, selected, entries, cal, suspension, onSelect, onLongPress }: PlanMonthGridProps) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const [gridW, setGridW] = useState(Math.max(280, width - t.space[4] * 2 - 2));
  const weeks = useMemo(() => monthGrid(month), [month]);
  const cellW = gridW / 7;
  // 每條可用寬度：格子內距 1×2、色條外距 1×2、文字內距 1×2；放不下 4 個字時單天項目改兩行
  const narrow = cellW - 6 < t.type.micro.fontSize * 4;
  const laneH = narrow ? t.type.micro.lineHeight * 2 + 3 : t.type.micro.lineHeight + 3;
  const dateH = t.type.control.lineHeight + 4;
  const labelH = t.type.micro.lineHeight;
  const barsTop = 2 + dateH + labelH;
  const cellH = barsTop + ROWS * laneH + t.type.micro.lineHeight + 4;

  return (
    <View testID="cal-grid" onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
      <View style={{ flexDirection: 'row' }}>
        {WEEK.map((w, i) => <Text key={w} testID={`cal-week-${i}`} style={[t.type.micro, { color: i === 0 || i === 6 ? t.c.plansHoliday : t.c.muted, flex: 1, textAlign: 'center', paddingVertical: 4 }]}>{w}</Text>)}
      </View>
      {weeks.map((week) => {
        const { segments, more } = layoutWeek(week, entries, ROWS);
        return (
          <View key={week[0]} style={{ height: cellH }}>
            <View style={{ flexDirection: 'row', flex: 1 }}>
              {week.map((d) => {
                const info = dayInfo(d, cal);
                const inMonth = d.startsWith(month);
                const on = d === selected;
                const sus = suspension.has(d);
                const items = entries.filter((x) => x.start <= d && x.end >= d);
                const label = sus ? '停班課' : info.name ?? (info.makeup ? '補班' : null);
                const labelColor = sus ? t.c.danger : info.name ? t.c.plansHoliday : t.c.ink2;
                const a11y = [formatDate(d), info.name, info.makeup ? '補班' : info.off ? '放假' : null, sus ? '停班停課' : null, `${items.length} 項`, ...items.map((x) => x.title)].filter(Boolean).join('，');
                return (
                  <Pressable
                    key={d}
                    accessibilityRole="button"
                    accessibilityLabel={a11y}
                    accessibilityHint="長按新增這天的行程"
                    accessibilityState={{ selected: on }}
                    onPress={() => onSelect(d)}
                    onLongPress={() => onLongPress(d)}
                    delayLongPress={400}
                    testID={`cal-${d}`}
                    style={{ flex: 1, padding: 1 }}
                  >
                    <View testID={info.off ? `cal-off-${d}` : undefined} style={{ flex: 1, borderRadius: t.radius.sm, alignItems: 'center', paddingTop: 2, backgroundColor: info.off ? t.c.plansHolidayTint : 'transparent', borderWidth: on ? 2 : 0, borderColor: t.accent, opacity: inMonth ? 1 : 0.45 }}>
                      <View style={{ height: dateH, minWidth: dateH, paddingHorizontal: 2, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: d === today ? t.accent : 'transparent' }}>
                        <Text testID={`cal-num-${d}`} style={[t.type.control, { color: d === today ? t.c.onAccent : info.off ? t.c.plansHoliday : t.c.ink }]}>{Number(d.slice(8))}</Text>
                      </View>
                      <Text numberOfLines={1} testID={label ? `cal-label-${d}` : undefined} style={[t.type.micro, { height: labelH, color: labelColor, maxWidth: '100%', paddingHorizontal: 1 }]}>{label ?? ''}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {/* 項目色條疊在格子上；不接收點擊（點格子選日、長按新增） */}
            <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, top: barsTop, height: ROWS * laneH + t.type.micro.lineHeight }}>
              {segments.map((s) => <Bar key={`${s.entry.key}-${week[0]}`} s={s} laneH={laneH} lines={narrow && s.span === 1 ? 2 : 1} />)}
              {more.map((n, col) => n ? (
                <Text key={col} testID={`cal-more-${week[col]}`} style={[t.type.micro, { position: 'absolute', top: ROWS * laneH, left: `${(col / 7) * 100}%`, width: `${100 / 7}%`, textAlign: 'center', color: t.c.muted }]}>+{n}</Text>
              ) : null)}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Bar({ s, laneH, lines }: { s: CalSegment; laneH: number; lines: number }) {
  const t = useTheme();
  const [color, tint] = toneColors(t, s.entry.tone);
  const multi = s.entry.start !== s.entry.end;
  const r = t.radius.sm / 2;
  return (
    <View testID={`cal-seg-${s.entry.start}-${s.entry.title}`} style={{ position: 'absolute', top: s.lane * laneH, left: `${(s.col / 7) * 100}%`, width: `${(s.span / 7) * 100}%`, height: laneH - 2, paddingLeft: s.continuesBefore ? 0 : 1, paddingRight: s.continuesAfter ? 0 : 1 }}>
      <View style={{
        flex: 1, flexDirection: 'row', overflow: 'hidden', opacity: s.entry.done ? 0.5 : 1,
        backgroundColor: multi ? color : tint,
        borderTopLeftRadius: s.continuesBefore ? 0 : r, borderBottomLeftRadius: s.continuesBefore ? 0 : r,
        borderTopRightRadius: s.continuesAfter ? 0 : r, borderBottomRightRadius: s.continuesAfter ? 0 : r,
      }}>
        <Text numberOfLines={lines} style={[t.type.micro, { flex: 1, paddingHorizontal: 1, color: multi ? t.c.onAccent : color, textDecorationLine: s.entry.done ? 'line-through' : 'none' }]}>
          {s.entry.title}
        </Text>
      </View>
    </View>
  );
}
