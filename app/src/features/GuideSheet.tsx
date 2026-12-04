import { GUIDE_COST_LABEL, guideById, type Guide, type GuideId, type GuideStep } from '@home/shared';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Badge, BottomSheet, Button, type BadgeTone } from '../components';
import { Icon } from '../components/Icon';
import { useTheme } from '../theme';

export const COST_TONE: Record<Guide['cost'], BadgeTone> = { free: 'ok', freeTier: 'ok', paid: 'warning', depends: 'neutral' };

export const openGuideLink = (url: string) => { void Linking.openURL(url).catch(() => 0); };

/** 費用、時間、要準備的東西 */
export function GuideMeta({ guide }: { guide: Guide }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1] }}>
      <Badge label={GUIDE_COST_LABEL[guide.cost]} tone={COST_TONE[guide.cost]} />
      <Badge label={`約 ${guide.minutes} 分鐘`} />
      {guide.needs.map((n) => <Badge key={n} label={`需要${n}`} />)}
    </View>
  );
}

/** 編號步驟；code 可選取複製 */
export function GuideSteps({ steps, compact }: { steps: GuideStep[]; compact?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: compact ? t.space[2] : t.space[3] }}>
      {steps.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: t.space[3], alignItems: 'flex-start' }} testID={`guide-step-${i + 1}`}>
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[t.type.micro, { color: t.c.onAccent }]}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1, gap: t.space[1] }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>{s.text}</Text>
            {s.code ? <Text selectable style={[t.type.code, { color: t.c.ink, backgroundColor: t.c.surfaceSubtle, borderRadius: t.radius.sm, paddingHorizontal: t.space[2], paddingVertical: t.space[1] }]}>{s.code}</Text> : null}
            {s.button && !compact ? <Text style={[t.type.caption, { color: t.c.muted }]}>按鈕：「{s.button}」</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * 欄位旁的教學（BottomSheet）：步驟、注意事項、開啟官網。
 * 這些連結多半在另一個 BottomSheet 裡，跳到教學頁會被原本的面板蓋住，所以內容直接放在面板裡、不換頁。
 */
export function GuideSheet({ id, visible, onClose }: { id: GuideId; visible: boolean; onClose: () => void }) {
  const g = guideById(id);
  if (!g) return null;
  return (
    <BottomSheet visible={visible} onClose={onClose} title={g.title} testID="guide-sheet"
      footer={<Button label="知道了" variant="secondary" block onPress={onClose} testID="guide-sheet-close" />}>
      <GuideMeta guide={g} />
      <GuideSteps steps={g.steps} compact />
      {g.links.map((l) => <Button key={l.url} label={l.label} icon="open" variant="outline" block onPress={() => openGuideLink(l.url)} testID="guide-sheet-link" />)}
      <GuideNotes guide={g} />
    </BottomSheet>
  );
}

/** 資料送到哪裡、注意事項、最後整理日期 */
export function GuideNotes({ guide }: { guide: Guide }) {
  const t = useTheme();
  const d = guide.verifiedAt.split('-').map(Number);
  return (
    <View style={{ gap: t.space[1] }}>
      {guide.sendsTo ? <Text style={[t.type.body, { color: t.c.ink2 }]}>設定後會送到：{guide.sendsTo}</Text> : null}
      {guide.notes.map((n) => <Text key={n} style={[t.type.body, { color: t.c.ink2 }]}>・{n}</Text>)}
      <Text style={[t.type.caption, { color: t.c.muted }]}>最後整理：{d[0]}/{d[1]}/{d[2]}。官網畫面可能改版，按鈕名稱以官網為準。</Text>
    </View>
  );
}

/** 「怎麼申請？」連結，點了開精簡教學 */
export function GuideLink({ id, label = '怎麼申請？', testID }: { id: GuideId; label?: string; testID?: string }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setOpen(true)} testID={testID ?? `guide-link-${id}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 32 }}>
        <Icon name="info" size={16} color={t.accent} />
        <Text style={[t.type.label, { color: t.accent }]}>{label}</Text>
      </Pressable>
      <GuideSheet id={id} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}
