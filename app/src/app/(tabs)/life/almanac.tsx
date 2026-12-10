import { almanacOf, festivalsOfLunarYear, solarToLunar, solarTermsOf, upcomingFestivals } from '@home/shared';
import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, EmptyState, Section, ModuleHeader } from '../../../components';
import { useLife } from '../../../features/useLife';
import { useToday } from '../../../data/today';
import { useTheme } from '../../../theme';

const md = (d: string) => d.slice(5).replace('-', '/');

/** issue 64 節氣與農民曆：全部在本機計算（不需要網路、不送出任何資料） */
export default function LifeAlmanac() {
  const t = useTheme();
  const life = useLife();
  const today = useToday();
  const alm = useMemo(() => almanacOf(today), [today]);
  const terms = useMemo(() => solarTermsOf(Number(today.slice(0, 4))), [today]);
  const fests = useMemo(() => {
    const l = solarToLunar(today);
    const all = l ? [...festivalsOfLunarYear(l.year), ...festivalsOfLunarYear(l.year + 1)] : [];
    const soon = new Set(upcomingFestivals(today, 1).map((f) => f.date));
    return all.filter((f) => f.date >= today).slice(0, 8).map((f) => ({ ...f, soon: soon.has(f.date) }));
  }, [today]);
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[4] }}><ModuleHeader title="生活資訊" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 80, gap: t.space[3] }} testID="life-almanac-page">
        {alm ? (
          <Card style={{ gap: t.space[2] }}>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{md(today)}・{alm.year.name}年（{alm.year.zodiac}）</Text>
            <Text style={[t.type.display, { color: t.c.ink }]} testID="almanac-lunar">農曆{alm.lunar}</Text>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>{alm.day}日・{alm.officer}日</Text>
            <Text style={[t.type.body, { color: t.c.ink2 }]} testID="almanac-term">
              {alm.termToday ? `今天${alm.termToday}` : `目前${alm.current.name}（${md(alm.current.date)} 起）`}・{alm.next.days} 天後{alm.next.name}（{md(alm.next.date)}）
            </Text>
          </Card>
        ) : <EmptyState icon="calendar" text="這一天超出農曆資料範圍。" />}
        {alm && life.settings?.yiJi !== false ? (
          <Section title="今日宜忌" icon="tip" testID="almanac-yiji">
            <Card style={{ gap: t.space[1] }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>宜　{alm.yi.join('、')}</Text>
              <Text style={[t.type.body, { color: t.c.ink }]}>忌　{alm.ji.join('、')}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>宜忌依建除十二神簡表，僅供參考；可在「自訂」關閉</Text>
            </Card>
          </Section>
        ) : null}
        {fests.length ? (
          <Section title="接下來的節日" icon="calendar" testID="almanac-festivals">
            <Card style={{ gap: t.space[1] }}>
              {fests.map((f) => (
                <View key={f.name + f.date} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[f.soon ? t.type.bodyStrong : t.type.body, { color: t.c.ink }]}>{f.name}</Text>
                  <Text style={[t.type.body, { color: t.c.ink2 }]}>{md(f.date)}</Text>
                </View>
              ))}
            </Card>
          </Section>
        ) : null}
        <Section title={`${today.slice(0, 4)} 年二十四節氣`} icon="clear" testID="almanac-terms">
          <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space[1] }}>
            {terms.map((s) => (
              <Text key={s.name} style={[s.name === alm?.current.name ? t.type.bodyStrong : t.type.body, { width: '33%', color: s.date < today ? t.c.muted : t.c.ink }]}>{s.name} {md(s.date)}</Text>
            ))}
          </Card>
        </Section>
        <Text style={[t.type.caption, { color: t.c.muted }]}>節氣以台北時間計算，農曆與節日依內建曆法資料</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
