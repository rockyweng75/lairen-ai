import { addDays, POLL_MAX_OPTIONS, POLL_STATUS_LABEL } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, EmptyState, Fab, fabClearance, FormField, SwipeGroup, SwipeRow, useToast, Toggle } from '../../../../components';
import { Icon } from '../../../../components/Icon';
import { mutations } from '../../../../data/mutations';
import { pollManagerError } from '../../mutations';
import { pollViews } from '../../polls';
import { useSession } from '../../../../data/session';
import { useToday } from '../../../../data/today';
import { ThemeProvider, useTheme } from '../../../../theme';

interface OptionForm { label: string; date: string; time: string }
interface Form { title: string; options: OptionForm[]; multi: boolean; allowMaybe: boolean; allowGuests: boolean; deadlineDate: string; deadlineTime: string; note: string }
const blank = (today: string): Form => ({ title: '', options: [{ label: '', date: '', time: '' }, { label: '', date: '', time: '' }], multi: true, allowMaybe: true, allowGuests: false, deadlineDate: addDays(today, 7), deadlineTime: '21:00', note: '' });

/** 出席意願調查清單（#80 ②）：進行中在前；發起人或管理者可左滑刪除（可復原） */
export default function PollsScreen() {
  return (
    <ThemeProvider module="plans">
      <PollList />
    </ThemeProvider>
  );
}

function PollList() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const list = useMemo(() => pollViews(sync, Date.now()), [sync]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string>();
  // 助手「週六聚餐誰能來」帶入：?new=1&title=家庭聚餐&date=2026-12-26（第一個選項帶日期）
  const params = useLocalSearchParams<{ new?: string; title?: string; date?: string }>();
  useEffect(() => {
    if (params.new !== '1') return;
    const b = blank(today);
    const date = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : '';
    setForm({ ...b, title: (params.title ?? '').slice(0, 40), options: [{ label: '', date, time: '' }, ...b.options.slice(1)] });
    router.setParams({ new: undefined, title: undefined, date: undefined } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.new]);

  const save = () => {
    if (!form) return;
    const m = mutations.createPoll({ title: form.title, options: form.options.map((o) => ({ label: o.label, date: o.date.trim() || null, time: o.time.trim() || null })), multi: form.multi, allowMaybe: form.allowMaybe, allowGuests: form.allowGuests, deadline: `${form.deadlineDate.trim()}T${form.deadlineTime.trim()}`, note: form.note }, Date.now());
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: `已發起調查「${form.title.trim()}」`, onUndo: async () => mutate({ label: '復原發起調查', ops: [{ entity: 'poll', entityId: m.ids!.id, kind: 'delete' }] }) });
    setForm(null);
    router.push(`/polls/${m.ids!.id}` as never);
  };
  const setOpt = (i: number, f: Partial<OptionForm>) => form && setForm({ ...form, options: form.options.map((o, j) => (j === i ? { ...o, ...f } : o)) });

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><BackHeader title="出席調查" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: fabClearance(t), gap: t.space[3] }} testID="polls">
        {!list.length ? <EmptyState icon="poll" text="還沒有調查。例：過年聚餐哪天方便？按右下 ＋ 發起。" /> : null}
        <SwipeGroup>
          {list.map((v) => {
            const body = (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <Icon name="poll" size={20} color={t.c.plansStrong} />
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{v.poll.title}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{v.state === 'Open' ? `${v.poll.deadline.slice(5).replace('-', '/').replace('T', ' ')} 截止・` : ''}{v.tally.answered.length}/{v.tally.answered.length + v.tally.pending.length} 人已回覆</Text>
                </View>
                <Badge label={POLL_STATUS_LABEL[v.state]} tone={v.state === 'Open' ? 'info' : v.state === 'Adopted' ? 'ok' : 'neutral'} />
              </View>
            );
            // 只有發起人或管理者能刪：其他人顯示一般卡片（沒有握把與疊層）
            if (pollManagerError(sync, v.poll.id, me?.id ?? null)) return (
              <Pressable key={v.poll.id} testID={`poll-${v.poll.title}`} accessibilityRole="button" onPress={() => router.push(`/polls/${v.poll.id}` as never)} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>
                {body}
              </Pressable>
            );
            return (
              <SwipeRow
                key={v.poll.id}
                id={v.poll.id}
                testID={`poll-${v.poll.title}`}
                onPress={() => router.push(`/polls/${v.poll.id}` as never)}
                actions={[{ label: '刪除', icon: 'delete', onPress: () => { const m = mutations.deletePoll(sync, v.poll.id, me?.id ?? null); if (typeof m === 'string') return toast.show({ message: m }); mutate(m); toast.show({ message: `已刪除調查「${v.poll.title}」`, onUndo: async () => mutate(mutations.restorePoll(v.poll.id)) }); } }]}
              >
                {body}
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        <Text style={[t.type.micro, { color: t.c.muted }]}>回覆全家看得到，不提供匿名（同步紀錄會記下是誰回覆的）。</Text>
      </ScrollView>
      <Fab label="發起調查" onPress={() => { setError(undefined); setForm(blank(today)); }} testID="poll-add" />
      <BottomSheet visible={!!form} onClose={() => setForm(null)} title="發起調查" testID="poll-sheet" footer={<Button label="發起" onPress={save} block testID="poll-save" />}>
        {form ? (
          <View style={{ gap: t.space[3] }}>
            <FormField label="標題" value={form.title} onChangeText={(v) => setForm({ ...form, title: v })} placeholder="例：過年聚餐" testID="poll-title" />
            <Text style={[t.type.label, { color: t.c.ink2 }]}>選項（日期時段或自由文字；有日期的採用時直接帶入行程）</Text>
            {form.options.map((o, i) => (
              <View key={i} style={{ gap: t.space[1], borderTopWidth: i ? 1 : 0, borderTopColor: t.c.divider, paddingTop: i ? t.space[2] : 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[2] }}>
                  <View style={{ flex: 1 }}><FormField label={`選項 ${i + 1}`} value={o.label} onChangeText={(v) => setOpt(i, { label: v })} placeholder="晚上／去奶奶家" testID={`poll-opt-${i}`} /></View>
                  {form.options.length > 2 ? <Pressable accessibilityRole="button" accessibilityLabel={`移除選項 ${i + 1}`} onPress={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i) })} hitSlop={8} style={{ padding: t.space[2] }}><Icon name="close" size={18} color={t.c.muted} /></Pressable> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                  <View style={{ flex: 3 }}><FormField label="日期（選填）" value={o.date} onChangeText={(v) => setOpt(i, { date: v })} placeholder="2027-01-30" testID={`poll-opt-${i}-date`} /></View>
                  <View style={{ flex: 2 }}><FormField label="時間（選填）" value={o.time} onChangeText={(v) => setOpt(i, { time: v })} placeholder="18:00" testID={`poll-opt-${i}-time`} /></View>
                </View>
              </View>
            ))}
            {form.options.length < POLL_MAX_OPTIONS ? <Button label="加選項" icon="add" variant="outline" size="md" onPress={() => setForm({ ...form, options: [...form.options, { label: '', date: '', time: '' }] })} testID="poll-opt-add" /> : null}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <View style={{ flex: 3 }}><FormField label="截止日期" value={form.deadlineDate} onChangeText={(v) => setForm({ ...form, deadlineDate: v })} testID="poll-deadline-date" /></View>
              <View style={{ flex: 2 }}><FormField label="時間" value={form.deadlineTime} onChangeText={(v) => setForm({ ...form, deadlineTime: v })} testID="poll-deadline-time" /></View>
            </View>
            {([['multi', '可複選'], ['allowMaybe', '可以回覆「待定」'], ['allowGuests', '可以帶人（填人數）']] as const).map(([k, label]) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{label}</Text>
                <Toggle value={form[k]} onValueChange={(v) => setForm({ ...form, [k]: v })} accessibilityLabel={label} testID={`poll-${k}`} />
              </View>
            ))}
            <FormField label="說明（選填）" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} testID="poll-note" />
            {error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="poll-error">{error}</Text> : null}
          </View>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}
