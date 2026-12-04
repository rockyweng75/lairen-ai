import { guideById, guideState, guideStateLabel } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { BackHeader, Badge, Button, EmptyState, Screen, Section } from '../../components';
import { GuideMeta, GuideNotes, GuideSteps, openGuideLink } from '../../features/GuideSheet';
import { useGuideStatus } from '../../features/useGuides';
import { useTheme } from '../../theme';

/** issue 144 教學頁：摘要、步驟、注意事項、開啟官網、前往設定（深層連結到對應欄位） */
export default function GuideScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const g = guideById(id ?? '');
  const status = useGuideStatus();

  if (!g) {
    return (
      <Screen>
        <BackHeader title="使用教學" />
        <EmptyState text="找不到這篇教學" actionLabel="看全部教學" actionIcon={null} onAction={() => router.replace('/guides' as never)} />
      </Screen>
    );
  }
  const st = status ? guideState(g.id, status) : null;

  return (
    <Screen>
      <BackHeader title={g.title} />
      <View style={{ backgroundColor: t.c.inventoryTint, borderRadius: t.radius.lg, padding: t.space[3], gap: t.space[2] }} testID="guide-hero">
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{g.summary}</Text>
        <GuideMeta guide={g} />
        {st ? <Badge label={guideStateLabel(st)} tone={st.kind === 'set' || st.kind === 'shared' ? 'ok' : 'neutral'} /> : null}
      </View>

      <Section title="步驟" testID="guide-steps">
        <GuideSteps steps={g.steps} />
      </Section>

      <Section title="注意事項" testID="guide-notes">
        <GuideNotes guide={g} />
      </Section>

      {g.links.map((l) => <Button key={l.url} label={l.label} icon="open" variant="outline" block onPress={() => openGuideLink(l.url)} testID="guide-link" />)}
      <Button label="前往設定" block onPress={() => router.push(g.settingsHref as never)} testID="guide-go-settings" />
    </Screen>
  );
}
