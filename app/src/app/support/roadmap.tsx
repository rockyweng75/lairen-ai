import { ROADMAP_STATE_LABEL, ROADMAP_UPDATED, roadmapFor, type RoadmapState, type RoadmapTab } from '@home/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BackHeader, Badge, Button, Card, EmptyState, Screen, SegmentedControl, type BadgeTone } from '../../components';
import { useSupportPublic } from '../../features/useSupport';
import { useTheme } from '../../theme';

const TONE: Record<RoadmapState, BadgeTone> = { doing: 'ok', next: 'info', funding: 'warning', idea: 'neutral', done: 'neutral' };
const TABS: Array<{ value: RoadmapTab; label: string }> = [{ value: 'upcoming', label: '接下來' }, { value: 'idea', label: '考慮中' }, { value: 'done', label: '已完成' }];

/**
 * 未來計畫（#55）：清單內建在 App、隨版本更新；有對應許願的項目顯示許願板票數（公開 JSON，最多一天讀一次）。
 */
export default function RoadmapScreen() {
  const t = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<RoadmapTab>('upcoming');
  const pub = useSupportPublic();
  const list = roadmapFor(tab, pub.data);

  return (
    <Screen>
      <BackHeader title="未來計畫" />
      <SegmentedControl value={tab} options={TABS} onChange={setTab} testID="roadmap-tabs" />
      {!list.length ? <EmptyState icon="roadmap" text="這一類目前沒有項目。計畫有更新時會列在這裡。" /> : null}
      <Card testID={`roadmap-list-${tab}`}>
        {list.map((i, idx) => (
          <View key={i.id} style={{ gap: t.space[1], paddingTop: idx ? t.space[3] : 0, borderTopWidth: idx ? 1 : 0, borderTopColor: t.c.divider }} testID={`roadmap-${i.id}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{i.title}</Text>
              <Badge label={i.state === 'done' && i.when ? `${ROADMAP_STATE_LABEL.done}・${i.when}` : ROADMAP_STATE_LABEL[i.state]} tone={TONE[i.state]} />
            </View>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{i.description}</Text>
            {i.votes !== null ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>{`贊助者票 ${i.votes}`}</Text> : null}
          </View>
        ))}
      </Card>
      {tab === 'upcoming' ? (
        <Button label="看集資目標" icon="goal" variant="outline" size="md" onPress={() => router.push('/support' as never)} testID="roadmap-goals" />
      ) : null}
      <Button label="看許願板" icon="tip" variant="outline" size="md" onPress={() => router.push('/support/wishes' as never)} testID="roadmap-wishes" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>{`計畫清單跟著 App 更新發布（${ROADMAP_UPDATED}）；「集資後進行」的項目達到集資目標才開始。票數來自許願板，打開時最多一天更新一次。`}</Text>
    </Screen>
  );
}
