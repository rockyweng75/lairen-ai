import { WISH_STATE_LABEL, sortWishes, type WishSort, type WishState } from '@home/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BackHeader, Badge, Card, EmptyState, Screen, Section, SegmentedControl, type BadgeTone } from '../../components';
import { updatedLabel, useSupportPublic } from '../../features/useSupport';
import { useTheme } from '../../theme';

const TONE: Record<WishState, BadgeTone> = { wish: 'neutral', evaluating: 'info', planned: 'ok', done: 'ok', declined: 'neutral' };
const SORTS: Array<{ value: WishSort; label: string }> = [{ value: 'votes', label: '票數最多' }, { value: 'newest', label: '最新' }, { value: 'planned', label: '已排入計畫' }];

/**
 * 許願板（#55）：所有人可看；資料來自公開 JSON（最多一天讀一次，離線用上次結果）。
 * 贊助者在 App 內許願、投票在 #55-B 接上 Google Play 贊助後開放。
 */
export default function WishesScreen() {
  const t = useTheme();
  const [sort, setSort] = useState<WishSort>('votes');
  const pub = useSupportPublic();
  const list = pub.data ? sortWishes(pub.data.wishes, sort) : [];
  const updated = updatedLabel(pub.data?.updatedAt);
  const emptyText = !pub.configured ? '許願板還沒開放，之後會在這裡顯示大家的願望與票數。'
    : !pub.data ? (pub.failed ? '暫時讀不到許願板，請稍後再試。' : '讀取中…')
      : sort === 'planned' ? '還沒有排入計畫的願望。' : '還沒有人許願。';

  return (
    <Screen>
      <BackHeader title="許願板" />
      <SegmentedControl value={sort} options={SORTS} onChange={setSort} testID="wishes-sort" />
      {pub.data && pub.failed ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="wishes-stale">暫時連不上，顯示上次的結果。</Text> : null}
      {!list.length ? <EmptyState icon="tip" text={emptyText} testID="wishes-empty" /> : (
        <Card testID="wishes-list">
          {list.map((w, idx) => (
            <View key={w.issue} style={{ gap: t.space[1], paddingTop: idx ? t.space[3] : 0, borderTopWidth: idx ? 1 : 0, borderTopColor: t.c.divider }} testID={`wish-${w.issue}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{w.title}</Text>
                <Badge label={WISH_STATE_LABEL[w.state]} tone={TONE[w.state]} />
              </View>
              {w.note ? <Text style={[t.type.caption, { color: t.c.muted }]}>{w.note}</Text> : null}
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{`贊助者票 ${w.votes}・#${w.issue}`}</Text>
            </View>
          ))}
        </Card>
      )}
      {updated ? <Text style={[t.type.caption, { color: t.c.muted }]}>{updated}</Text> : null}
      <Section title="怎麼參與" icon="info" testID="wishes-how">
        <Text style={[t.type.body, { color: t.c.ink2 }]}>・所有人都能看{'\n'}・贊助者可以在 App 裡許願、投「贊助者票」，每筆贊助一票（Google Play 贊助開放後啟用）{'\n'}・每月挑贊助者票最多的一項評估，結果寫在「未來計畫」</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]}>不需要帳號，不綁姓名或 Email。</Text>
      </Section>
    </Screen>
  );
}
