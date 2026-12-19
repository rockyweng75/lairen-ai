import { addDays, ROUND_DEFAULT_TITLE, ROUND_KIND_LABEL, ROUND_KINDS, ROUND_QTY_MAX, roundOpen, roundOrderText, roundSummary, todayTaipei, type MealRoundLike, type RoundKind } from '@home/shared';
import * as Clipboard from 'expo-clipboard';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, Section, Stepper, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { mealRounds, memberIds, memberNames, roundReplies } from '../meals';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';

const pad = (n: number) => String(n).padStart(2, '0');
/** 預設截止：現在起 30 分鐘、取整到 5 分；過了 23:55 就用 23:59 */
function defaultDeadline(now = new Date()): string {
  const tp = new Date(now.getTime() + 8 * 3600000 + 30 * 60000);
  const m = Math.ceil(tp.getUTCMinutes() / 5) * 5;
  const h = tp.getUTCHours() + Math.floor(m / 60);
  if (tp.toISOString().slice(0, 10) !== todayTaipei(now) || h > 23) return '23:59';
  return `${pad(h)}:${pad(m % 60)}`;
}

/**
 * 臨時統計（飲料、宵夜）：任何成員發起，大家回覆要／不要＋品項與份數；發起人看到合併後的訂購清單，可複製、提前結束。
 * 只列今天與明天的統計（含已截止的）；發起人或管理者左滑可結束或刪除（可復原）。
 */
export function MealRounds() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const now = Date.now();
  const today = todayTaipei(new Date(now));
  const names = useMemo(() => memberNames(sync), [sync]);
  const ids = useMemo(() => memberIds(sync), [sync]);
  const replies = useMemo(() => roundReplies(sync), [sync]);
  const rounds = useMemo(() => mealRounds(sync).filter((r) => r.date >= today && r.date <= addDays(today, 1)).sort((a, b) => (a.date + a.deadline).localeCompare(b.date + b.deadline)), [sync, today]);
  const [creating, setCreating] = useState<{ kind: RoundKind; title: string; deadline: string; note: string } | null>(null);
  const [want, setWant] = useState<{ round: MealRoundLike; item: string; qty: number } | null>(null);
  const [error, setError] = useState<string>();
  const name = (id: string) => names.get(id) ?? '家人';
  const canManage = (r: MealRoundLike) => !!me && (r.createdBy === me.id || me.role === 'Admin');

  const create = () => {
    if (!creating) return;
    const m = mutations.createRound({ ...creating, date: today }, me?.id ?? null);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    setCreating(null);
    toast.show({ message: `已發起「${creating.title.trim()}」，已通知家人`, onUndo: async () => mutate(m.undo) });
  };
  const reply = (round: MealRoundLike, yes: boolean, item?: string, qty?: number) => {
    const m = mutations.replyRound(sync, { roundId: round.id, want: yes, item, qty }, Date.now(), today, me?.id ?? null);
    if (typeof m === 'string') { if (want) setError(m); else toast.show({ message: m }); return false; }
    mutate(m);
    toast.show({ message: yes ? `已回覆要${item ? `：${item}` : ''}${qty && qty > 1 ? ` ×${qty}` : ''}` : '已回覆不要', onUndo: async () => mutate(m.undo) });
    return true;
  };
  const close = (r: MealRoundLike, closed: boolean) => {
    const m = mutations.closeRound(sync, r.id, closed, me);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: closed ? '已結束統計' : '已重新開放', onUndo: async () => { const u = mutations.closeRound(sync, r.id, !closed, me); if (typeof u !== 'string') mutate(u); } });
  };
  const remove = (r: MealRoundLike) => {
    const m = mutations.deleteRound(sync, r.id, me);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: `已刪除「${r.title}」`, onUndo: async () => mutate(mutations.restoreRound(r.id)) });
  };
  const copy = async (r: MealRoundLike) => {
    await Clipboard.setStringAsync(roundOrderText(r.title, roundSummary(r.id, ids, replies)));
    toast.show({ message: '已複製訂購清單' });
  };

  return (
    <Section title="臨時統計" icon="dining" testID="meal-rounds"
      right={me ? <Button label="發起" icon="add" variant="secondary" onPress={() => { setError(undefined); setCreating({ kind: 'Drink', title: ROUND_DEFAULT_TITLE.Drink, deadline: defaultDeadline(), note: '' }); }} testID="round-new" /> : undefined}>
      {!rounds.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>想訂飲料、買宵夜？發起後家人回覆要不要和品項，自動合併成訂購清單。</Text> : null}
      <SwipeGroup>
        {rounds.map((r) => {
          const open = roundOpen(r, now, today);
          const sum = roundSummary(r.id, ids, replies);
          const mine = sum.rows.find((x) => x.memberId === me?.id);
          const body = (
              <View style={{ padding: t.space[3], gap: t.space[1] }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{r.title}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>
                  {ROUND_KIND_LABEL[r.kind]}・{name(r.createdBy)}發起・{r.date === today ? '' : '明天 '}{open ? `${r.deadline} 截止` : '已截止'}{r.note ? `・${r.note}` : ''}
                </Text>
                <Text style={[t.type.body, { color: t.c.ink }]} testID={`round-sum-${r.title}`}>
                  {sum.want} 人要・共 {sum.total} 份{sum.pending ? `・${sum.pending} 人未回覆` : ''}
                </Text>
                {sum.lines.map((l) => (
                  <Text key={l.item} style={[t.type.caption, { color: t.c.ink2 }]}>{l.item} ×{l.qty}（{l.members.map(name).join('、')}）</Text>
                ))}
                {open && me ? (
                  <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap', alignItems: 'center' }}>
                    <Chip role="radio" label={mine?.want ? `要${mine.item ? `：${mine.item}` : ''}${mine.qty > 1 ? ` ×${mine.qty}` : ''}` : '要'} selected={mine?.want === true}
                      onPress={() => { setError(undefined); setWant({ round: r, item: mine?.item ?? '', qty: mine?.qty || 1 }); }} testID={`round-want-${r.title}`} />
                    <Chip role="radio" label="不要" selected={mine?.want === false} onPress={() => reply(r, false)} testID={`round-no-${r.title}`} />
                  </View>
                ) : null}
                {sum.total && canManage(r) ? <Button label="複製訂購清單" icon="open" variant="secondary" onPress={() => void copy(r)} testID={`round-copy-${r.title}`} /> : null}
              </View>
            );
            return canManage(r) ? (
              <SwipeRow key={r.id} id={r.id} testID={`round-${r.title}`}
                actions={[open ? { label: '結束', icon: 'check', onPress: () => close(r, true) } : { label: '重新開放', icon: 'undo', onPress: () => close(r, false) }, { label: '刪除', icon: 'delete', onPress: () => remove(r) }]}>
                {body}
              </SwipeRow>
            ) : <View key={r.id} testID={`round-${r.title}`}>{body}</View>;
        })}
      </SwipeGroup>

      <BottomSheet visible={!!creating} onClose={() => setCreating(null)} title="發起臨時統計" testID="round-sheet"
        footer={<Button label="發起並通知家人" block onPress={create} testID="round-create" />}>
        {creating ? (
          <View style={{ gap: t.space[3] }}>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              {ROUND_KINDS.map((k) => (
                <Chip key={k} role="radio" label={ROUND_KIND_LABEL[k]} selected={creating.kind === k} testID={`round-kind-${k}`}
                  onPress={() => setCreating({ ...creating, kind: k, title: !creating.title || Object.values(ROUND_DEFAULT_TITLE).includes(creating.title) ? ROUND_DEFAULT_TITLE[k] : creating.title })} />
              ))}
            </View>
            <FormField label="標題" value={creating.title} onChangeText={(v) => setCreating({ ...creating, title: v })} placeholder="例：要吃雞排嗎？" testID="round-title" />
            <FormField label="截止時間（今天）" value={creating.deadline} onChangeText={(v) => setCreating({ ...creating, deadline: v })} placeholder="21:30" testID="round-deadline" />
            <FormField label="店家或說明（選填）" value={creating.note} onChangeText={(v) => setCreating({ ...creating, note: v })} placeholder="例：巷口五十嵐" error={error} testID="round-note" />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={!!want} onClose={() => setWant(null)} title={want ? `${want.round.title}` : ''} testID="round-want-sheet"
        footer={<Button label="回覆要" block onPress={() => { if (want && reply(want.round, true, want.item, want.qty)) setWant(null); }} testID="round-want-save" />}>
        {want ? (
          <View style={{ gap: t.space[3] }}>
            <FormField label="品項（選填）" value={want.item} onChangeText={(v) => setWant({ ...want, item: v })} placeholder={want.round.kind === 'Drink' ? '例：珍奶半糖少冰' : '例：鹹酥雞不要辣'} error={error} testID="round-item" />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>份數</Text>
              <Stepper value={want.qty} min={1} onChange={(v) => setWant({ ...want, qty: Math.min(ROUND_QTY_MAX, v) })} testID="round-qty" />
            </View>
          </View>
        ) : null}
      </BottomSheet>
    </Section>
  );
}
