import { GUIDE_COST_LABEL, GUIDE_GROUP_LABEL, guideState, guideStateLabel, visibleGuides, type GuideGroup, type GuideState } from '@home/shared';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { BackHeader, Badge, Screen, Section, type BadgeTone } from '../../components';
import { Icon, type IconName } from '../../components/Icon';
import { isModuleOn } from '../../data/modules';
import { useSession } from '../../data/session';
import { useGuideStatus } from '../../features/useGuides';
import { useTheme } from '../../theme';

const GROUPS: GuideGroup[] = ['ai', 'life', 'sync'];
const GROUP_ICON: Record<GuideGroup, IconName> = { ai: 'assistant', life: 'weather', sync: 'sync' };
const STATE_TONE: Record<GuideState['kind'], BadgeTone> = { set: 'ok', shared: 'ok', waiting: 'pending', unset: 'neutral', locked: 'neutral' };

/**
 * issue 144 使用教學總覽：依 AI 助手／生活資訊／同步與家人分組，顯示費用與設定狀態。
 * 狀態只看「有沒有設定」；上鎖的模組只顯示「已上鎖」，不為了顯示狀態而解鎖。
 */
export default function GuidesScreen() {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const status = useGuideStatus();
  const guides = visibleGuides((m) => isModuleOn(sync, m));

  return (
    <Screen>
      <BackHeader title="使用教學" />
      <Text style={[t.type.body, { color: t.c.ink2 }]}>申請金鑰、設定同步與邀請家人的步驟。內容存在 App 裡，沒有網路也能看。</Text>
      {GROUPS.map((group) => {
        const list = guides.filter((g) => g.group === group);
        if (!list.length) return null;
        return (
          <Section key={group} title={GUIDE_GROUP_LABEL[group]} icon={GROUP_ICON[group]} testID={`guides-group-${group}`}>
            {list.map((g, i) => {
              const st = status ? guideState(g.id, status) : null;
              return (
                <Pressable key={g.id} accessibilityRole="button" accessibilityLabel={`${g.title}，${GUIDE_COST_LABEL[g.cost]}${st ? `，${guideStateLabel(st)}` : ''}`}
                  onPress={() => router.push(`/guides/${g.id}` as never)} testID={`guide-row-${g.id}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch, paddingVertical: t.space[2], borderTopWidth: i ? 1 : 0, borderTopColor: t.c.divider }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{g.title}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]}>{GUIDE_COST_LABEL[g.cost]}・約 {g.minutes} 分鐘</Text>
                  </View>
                  {st ? <Badge label={guideStateLabel(st)} tone={STATE_TONE[st.kind]} /> : null}
                  <Icon name="forward" size={18} color={t.c.muted} />
                </Pressable>
              );
            })}
          </Section>
        );
      })}
    </Screen>
  );
}
