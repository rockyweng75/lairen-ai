import { FEEDBACK_STATE_LABEL, type FeedbackState } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Badge, BackHeader, Button, Card, EmptyState, Screen } from '../../components';
import { feedbackStatusUrl, loadMine, loadStatuses, type MyReport } from '../../data/feedback';
import { useTheme } from '../../theme';

/**
 * 我的回報（#86）：這台送出給開發者的回報與編號；狀態從公開 JSON 取得（沒設定時只顯示編號）。
 * 只記在這台裝置，不同步。
 */
export default function MyFeedback() {
  const t = useTheme();
  const router = useRouter();
  const [mine, setMine] = useState<MyReport[] | null>(null);
  const [status, setStatus] = useState<Record<number, { state: FeedbackState; version?: string }> | null>(null);
  useEffect(() => {
    void loadMine().then((m) => {
      setMine(m);
      if (feedbackStatusUrl()) void loadStatuses(m.map((x) => x.issue)).then(setStatus);
    });
  }, []);

  return (
    <Screen>
      <BackHeader title="我的回報" />
      {mine && !mine.length ? (
        <EmptyState icon="send" text="還沒有送出過回報。用分享或複製寄出的回報不會出現在這裡。" testID="feedback-mine-empty" />
      ) : null}
      {(mine ?? []).map((r) => {
        const s = status?.[r.issue];
        return (
          <Card key={r.issue} testID={`feedback-mine-${r.issue}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{`#${r.issue}`}</Text>
              {s ? <Badge label={`${FEEDBACK_STATE_LABEL[s.state]}${s.state === 'fixed' && s.version ? `・${s.version}` : ''}`} tone={s.state === 'fixed' ? 'ok' : s.state === 'open' ? 'pending' : 'neutral'} /> : null}
            </View>
            <Text style={[t.type.body, { color: t.c.ink2 }]} numberOfLines={2}>{r.title.replace(/^\[回報\]\s*/, '')}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{`送出於 ${r.at.slice(0, 10)}`}</Text>
          </Card>
        );
      })}
      <Button label="回報新問題" variant="outline" size="md" onPress={() => router.replace('/feedback' as never)} testID="feedback-new" />
    </Screen>
  );
}
