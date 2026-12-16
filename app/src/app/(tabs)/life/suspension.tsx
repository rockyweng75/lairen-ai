import { addDays, DISASTER_SUPPLIES, shortages, SUSPENSION_LABEL, TW_COUNTIES, type LifeTip } from '@home/shared';
import { useMemo, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, Button, Card, EmptyState, Section, ModuleHeader } from '../../../components';
import { LifeTipSheet } from '../../../features/LifeTipSheet';
import { useLife } from '../../../features/useLife';
import { lifeEvents, stockList } from '../../../data/life';
import { isModuleOn } from '../../../data/modules';
import { useSession } from '../../../data/session';
import { SourceCredit } from '../../../features/SourceCredit';
import { useTheme } from '../../../theme';
import { useToday } from '../../../data/today';

const TONE = { stop: 'warning', partial: 'info', school: 'warning', work: 'warning', other: 'neutral', normal: 'neutral' } as const;
const TYPHOON_TODO = '防颱檢查：陽台盆栽、排水孔、車輛移到高處';

/**
 * 停班停課（#49）：不設地點，依人事總處公告原文列出全部縣市，有停班或停課的排前面；
 * 下方「需要的話」由使用者自行判斷是否適用，按了才寫入（防災物品加採購清單、當天與隔天的安排改期、防颱檢查待辦）。
 */
export default function LifeSuspension() {
  const t = useTheme();
  const { sync } = useSession();
  const life = useLife();
  const [tip, setTip] = useState<LifeTip | null>(null);
  const today = useToday();
  const s = life.suspension?.data ?? null;
  const listed = new Set(s?.entries.map((e) => e.county) ?? []);
  const others = TW_COUNTIES.filter((c) => !listed.has(c));
  const inventoryOn = isModuleOn(sync, 'inventory');
  const short = useMemo(() => (inventoryOn ? shortages(stockList(sync), DISASTER_SUPPLIES) : []), [sync, inventoryOn]);
  const soon = useMemo(() => lifeEvents(sync, today).filter((e) => e.date <= addDays(today, 1)), [sync, today]);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><ModuleHeader title="停班停課" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 80, gap: t.space[3] }} testID="life-suspension">
        <Text style={[t.type.caption, { color: t.c.muted }]}>依行政院人事行政總處公告原文列出，請依你家實際所在縣市判斷。{s?.updatedAt ? `更新時間 ${s.updatedAt}` : ''}</Text>
        {!s ? <EmptyState icon="alert" text="還沒有取得公告。開啟生活資訊時會自動查詢。" />
          : !s.active ? <Card><Text style={[t.type.body, { color: t.c.ink2 }]} testID="suspension-none">目前沒有停班停課訊息。</Text></Card>
          : (
            <Card style={{ gap: 0 }} testID="suspension-list">
              {s.entries.map((e, i) => (
                <View key={`${e.county}-${i}`} style={{ paddingVertical: t.space[2], borderTopWidth: i ? 1 : 0, borderTopColor: t.c.divider, gap: 2 }} testID={`county-${e.county}`}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{e.county}</Text>
                    <Badge label={SUSPENSION_LABEL[e.status]} tone={TONE[e.status]} />
                  </View>
                  <Text style={[t.type.caption, { color: t.c.ink2 }]}>{e.text}</Text>
                </View>
              ))}
              {others.length ? <Text style={[t.type.caption, { color: t.c.muted, paddingTop: t.space[2] }]}>未列出：{others.join('、')}</Text> : null}
            </Card>
          )}

        {s?.active ? (
          <Section title="需要的話" icon="tip" right={<Text style={[t.type.caption, { color: t.c.muted }]}>按了才寫入</Text>}>
            {inventoryOn ? (
              <>
                <Text style={[t.type.body, { color: t.c.ink2 }]}>{short.length ? `防災物品不足：${short.map((x) => x.name).join('、')}` : '防災物品存量都足夠'}</Text>
                {short.length ? <Button label={`加進採購清單（${short.length} 項）`} block onPress={() => setTip({ id: 'sus-supplies', kind: 'storm', title: '防災物品加進採購清單', body: '勾選要加入的項目；已在清單上的會略過。', actionLabel: null, action: { type: 'addShopping', items: short } })} testID="sus-supplies" /> : null}
              </>
            ) : null}
            {soon.length ? <Text style={[t.type.label, { color: t.c.muted }]}>今天與明天的安排</Text> : null}
            {soon.map((e) => (
              <View key={`${e.kind}:${e.id}:${e.date}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{e.date === today ? '今天' : '明天'}{e.time ? ` ${e.time}` : ''} {e.title}</Text>
                <Button label="改期" size="sm" variant="outline" onPress={() => setTip({ id: `sus-move-${e.id}`, kind: 'rain', title: `「${e.title}」改期`, body: `原本排在${e.date === today ? '今天' : '明天'}`, actionLabel: null, action: { type: 'reschedule', event: e, suggest: null } })} testID={`sus-move-${e.id}`} />
              </View>
            ))}
            {isModuleOn(sync, 'plans') ? <Button label="加「防颱檢查」待辦" variant="secondary" size="md" block onPress={() => setTip({ id: 'sus-typhoon', kind: 'storm', title: '加防颱檢查待辦', body: TYPHOON_TODO, actionLabel: null, action: { type: 'addTodo', title: TYPHOON_TODO, date: today } })} testID="sus-typhoon" /> : null}
          </Section>
        ) : null}
        <Button label="看人事總處原公告" icon="open" variant="outline" size="sm" onPress={() => void Linking.openURL('https://www.dgpa.gov.tw/typh/daily/nds.html')} />
        <SourceCredit ids={['suspension']} at={life.suspension?.at} testID="suspension-source" />
        <Text style={[t.type.micro, { color: t.c.muted }]}>有公告時每 30 分鐘、沒公告每 6 小時最多查 1 次，只在開 App 時查。</Text>
      </ScrollView>
      <LifeTipSheet tip={tip} forecast={null} onClose={() => setTip(null)} />
    </SafeAreaView>
  );
}
