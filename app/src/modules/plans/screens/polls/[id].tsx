import { addDays, canNudge, optionLabel, POLL_ANSWER_LABEL, POLL_STATUS_LABEL, todayTaipei, type PollAnswer } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, EmptyState, FormField, Section, Stepper, useToast } from '../../../../components';
import { memberNames } from '../../meals';
import { mutations } from '../../../../data/mutations';
import { canManagePoll, pollView, pollVotes } from '../../polls';
import { useSession } from '../../../../data/session';
import { useToday } from '../../../../data/today';
import { ThemeProvider, useTheme } from '../../../../theme';

/** 調查詳細（#80 ②）：選項統計、每人回覆、我的回覆；發起人可採用（建立行程）、提醒未回覆、延長、提前結束 */
export default function PollDetailScreen() {
  return (
    <ThemeProvider module="plans">
      <PollDetail />
    </ThemeProvider>
  );
}

function PollDetail() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const v = useMemo(() => pollView(sync, id ?? '', Date.now()), [sync, id]);
  const names = useMemo(() => memberNames(sync), [sync]);
  const votes = useMemo(() => pollVotes(sync, id), [sync, id]);
  const mine = votes.find((x) => x.memberId === me?.id);
  const [answer, setAnswer] = useState<PollAnswer>('Yes');
  const [choices, setChoices] = useState<string[]>([]);
  const [guests, setGuests] = useState(0);
  const [note, setNote] = useState('');
  const [adopt, setAdopt] = useState<{ optionId: string; date: string; time: string } | null>(null);
  const [extend, setExtend] = useState<{ date: string; time: string } | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!mine) return;
    setAnswer(mine.answer);
    setChoices(mine.choices);
    setGuests(mine.guests);
    setNote(mine.note ?? '');
  }, [mine?.answer, mine?.choices.join(), mine?.guests, mine?.note]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!v) return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><BackHeader title="出席調查" /></View>
      <EmptyState icon="poll" text="找不到這個調查，可能已被刪除。" />
    </SafeAreaView>
  );
  const { poll, state, tally } = v;
  const manage = canManagePoll(poll, me);
  const total = tally.answered.length + tally.pending.length;
  const maxPeople = Math.max(1, ...tally.options.map((o) => o.people));
  const run = <M extends { undo: Parameters<typeof mutate>[0] } & Parameters<typeof mutate>[0]>(m: M | string, message: string) => {
    if (typeof m === 'string') { toast.show({ message: m }); return false; }
    mutate(m);
    toast.show({ message, onUndo: async () => mutate(m.undo) });
    return true;
  };
  const submit = () => {
    if (!me) return;
    run(mutations.votePoll(sync, poll, { memberId: me.id, answer, choices: poll.multi ? choices : choices.slice(0, 1), guests, note }, Date.now()), `已回覆「${poll.title}」${POLL_ANSWER_LABEL[answer]}`);
  };
  const toggle = (oid: string) => setChoices((c) => (poll.multi ? (c.includes(oid) ? c.filter((x) => x !== oid) : [...c, oid]) : [oid]));
  const adopted = poll.adoptedOption ? poll.options.find((o) => o.id === poll.adoptedOption) : null;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><BackHeader title={poll.title} /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 120, gap: t.space[3] }} testID="poll-detail">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <Badge label={POLL_STATUS_LABEL[state]} tone={state === 'Open' ? 'info' : state === 'Adopted' ? 'ok' : 'neutral'} />
          <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]} testID="poll-progress">{poll.deadline.slice(5).replace('-', '/').replace('T', ' ')} 截止・{tally.answered.length}/{total} 人已回覆</Text>
        </View>
        {poll.note ? <Text style={[t.type.body, { color: t.c.ink2 }]}>{poll.note}</Text> : null}
        {adopted ? <Card testID="poll-adopted"><Text style={[t.type.bodyStrong, { color: t.c.plansStrong }]}>已採用 {optionLabel(adopted)}，已加到家庭計劃行程</Text></Card> : null}

        <Section title={`${poll.multi ? '可複選' : '單選'}${poll.allowGuests ? '・可帶人' : ''}`} testID="poll-tally">
          {tally.options.map((o) => (
            <View key={o.option.id} style={{ gap: 4, paddingVertical: t.space[1] }} testID={`poll-opt-${optionLabel(o.option)}`}>
              <View style={{ flexDirection: 'row' }}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{optionLabel(o.option)}</Text>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID={`poll-people-${o.option.id}`}>{o.people} 人{o.maybe.length ? `・待定 ${o.maybe.length}` : ''}</Text>
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: t.c.surfaceSubtle, overflow: 'hidden' }}>
                <View style={{ width: `${(o.people / maxPeople) * 100}%`, height: '100%', backgroundColor: t.c.plans }} />
              </View>
            </View>
          ))}
        </Section>

        <Section title="大家的回覆" testID="poll-votes">
          {[...tally.answered, ...tally.pending].map((mid) => {
            const vote = votes.find((x) => x.memberId === mid);
            const name = names.get(mid) ?? '家人';
            const picked = vote?.choices.map((c) => poll.options.find((o) => o.id === c)).filter(Boolean).map((o) => optionLabel(o!)).join('、');
            return (
              <View key={mid} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: t.space[1] }} testID={`poll-vote-${name}`}>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>{name}{vote?.guests ? `　＋${vote.guests} 人` : ''}</Text>
                  {picked || vote?.note ? <Text style={[t.type.micro, { color: t.c.muted }]}>{[picked, vote?.note].filter(Boolean).join('・')}</Text> : null}
                </View>
                <Badge label={vote ? POLL_ANSWER_LABEL[vote.answer] : '尚未回覆'} tone={!vote ? 'neutral' : vote.answer === 'Yes' ? 'ok' : vote.answer === 'Maybe' ? 'pending' : 'warning'} />
              </View>
            );
          })}
        </Section>

        {state === 'Open' && me ? (
          <Section title={mine ? '改我的回覆' : '我的回覆'} testID="poll-mine">
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              {(['Yes', 'No', ...(poll.allowMaybe ? ['Maybe'] : [])] as PollAnswer[]).map((a) => <Chip key={a} role="radio" label={POLL_ANSWER_LABEL[a]} selected={answer === a} onPress={() => setAnswer(a)} testID={`poll-answer-${a}`} />)}
            </View>
            {answer !== 'No' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {poll.options.map((o) => <Chip key={o.id} role={poll.multi ? 'button' : 'radio'} label={optionLabel(o)} selected={choices.includes(o.id)} onPress={() => toggle(o.id)} testID={`poll-choice-${o.id}`} />)}
              </View>
            ) : null}
            {poll.allowGuests && answer !== 'No' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>另外帶幾位</Text>
                <Stepper value={guests} onChange={setGuests} min={0} unit="人" testID="poll-guests" />
              </View>
            ) : null}
            <FormField label="備註（選填）" value={note} onChangeText={setNote} placeholder="例：只能 1/30" testID="poll-vote-note" />
            <Button label={mine ? '更新回覆' : '送出回覆'} onPress={submit} block testID="poll-vote-save" />
          </Section>
        ) : state !== 'Adopted' ? <Text style={[t.type.caption, { color: t.c.muted }]}>調查已截止，不能再改回覆。</Text> : null}

        {manage && state !== 'Adopted' ? (
          <Section title="發起人" testID="poll-manage">
            <Button label={tally.best ? `採用 ${optionLabel(poll.options.find((o) => o.id === tally.best)!)}` : '採用一個選項'} icon="calendar" onPress={() => { const o = poll.options.find((x) => x.id === (tally.best ?? poll.options[0].id))!; setError(undefined); setAdopt({ optionId: o.id, date: o.date ?? '', time: o.time ?? '' }); }} block testID="poll-adopt-open" />
            {state === 'Open' ? (
              <Button label={canNudge(poll, today) ? `提醒未回覆（${tally.pending.length} 人）` : '今天已提醒過'} variant="outline" disabled={!canNudge(poll, today) || !tally.pending.length} onPress={() => run(mutations.nudgePoll(sync, poll, todayTaipei(), Date.now(), me?.id ?? null), `已提醒 ${tally.pending.length} 位未回覆的家人`)} block testID="poll-nudge" />
            ) : null}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <View style={{ flex: 1 }}><Button label="延長截止" variant="outline" size="md" onPress={() => { setError(undefined); setExtend({ date: addDays(today, 3), time: poll.deadline.slice(11) }); }} block testID="poll-extend-open" /></View>
              {state === 'Open' ? <View style={{ flex: 1 }}><Button label="提前結束" variant="outline" size="md" onPress={() => run(mutations.closePoll(sync, poll, me?.id ?? null), '已結束調查')} block testID="poll-close" /></View> : null}
            </View>
          </Section>
        ) : null}
      </ScrollView>

      <BottomSheet visible={!!adopt} onClose={() => setAdopt(null)} title="採用並加到行程" testID="poll-adopt-sheet" footer={<Button label="採用" onPress={() => {
        if (!adopt) return;
        const m = mutations.adoptPoll(sync, poll, adopt.optionId, { date: adopt.date.trim() || null, time: adopt.time.trim() || null }, Date.now(), me?.id ?? null);
        if (typeof m === 'string') return setError(m);
        mutate(m);
        toast.show({ message: `已採用並加到行程「${poll.title}」`, onUndo: async () => mutate(m.undo), action: { label: '查看', onPress: () => router.push(`/plans?date=${adopt.date || ''}` as never) } });
        setAdopt(null);
      }} block testID="poll-adopt-save" />}>
        {adopt ? (
          <View style={{ gap: t.space[3] }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {tally.options.map((o) => <Chip key={o.option.id} role="radio" label={`${optionLabel(o.option)}・${o.people} 人`} selected={adopt.optionId === o.option.id} onPress={() => setAdopt({ optionId: o.option.id, date: o.option.date ?? '', time: o.option.time ?? '' })} testID={`poll-adopt-${o.option.id}`} />)}
            </View>
            <FormField label="行程日期" value={adopt.date} onChangeText={(x) => setAdopt({ ...adopt, date: x })} placeholder="2027-01-30" testID="poll-adopt-date" />
            <FormField label="時間（選填，空白＝整天）" value={adopt.time} onChangeText={(x) => setAdopt({ ...adopt, time: x })} placeholder="18:00" testID="poll-adopt-time" />
            <Text style={[t.type.caption, { color: t.c.muted }]}>參加者＝選這個選項「參加」的家人，會收到通知。</Text>
            {error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="poll-adopt-error">{error}</Text> : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={!!extend} onClose={() => setExtend(null)} title="延長截止" testID="poll-extend-sheet" footer={<Button label="延長" onPress={() => {
        if (!extend) return;
        const m = mutations.extendPoll(sync, poll, `${extend.date.trim()}T${extend.time.trim()}`, Date.now(), me?.id ?? null);
        if (typeof m === 'string') return setError(m);
        mutate(m);
        toast.show({ message: `已延長到 ${extend.date.slice(5).replace('-', '/')} ${extend.time}`, onUndo: async () => mutate(m.undo) });
        setExtend(null);
      }} block testID="poll-extend-save" />}>
        {extend ? (
          <View style={{ gap: t.space[3] }}>
            <FormField label="截止日期" value={extend.date} onChangeText={(x) => setExtend({ ...extend, date: x })} testID="poll-extend-date" />
            <FormField label="時間" value={extend.time} onChangeText={(x) => setExtend({ ...extend, time: x })} testID="poll-extend-time" />
            {error ? <Text style={[t.type.caption, { color: t.c.danger }]}>{error}</Text> : null}
          </View>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}
