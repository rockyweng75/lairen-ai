import { addDays, allMeals, cookLine, currentMeal, cutoffOf, DEFAULT_MEAL_CUTOFF, MEAL_LABEL, MEAL_STATUS_LABEL, MEALS, mealReplyState, mealsOn, type Meal, type MealHabitRule, type MealSettings, type MealStatus } from '@home/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, Button, Card, Chip, FormField, ModuleHeader, SegmentedControl, Section, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { Icon } from '../../../components/Icon';
import { mealDayOff, mealHabits, mealSettingsOf, mealView, memberNames, mealStatsOn } from '../../../data/meals';
import { MealRounds } from '../../../features/MealRounds';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { LATE_TIMES, ReplyChips, useMealReply, useStatusTone } from '../../../features/MealReply';
import { useTheme } from '../../../theme';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * 今晚吃飯（#80 ①）：吃／晚到／不吃人數、每人回覆（自己的可按）、掌廚者看到「準備 N 人份、M 份留到幾點」；
 * 沒回覆時依習慣（家庭設定可關）；截止後仍可改並通知掌廚者。
 */
export default function PlanMeals() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const settings = useMemo(() => mealSettingsOf(sync), [sync]);
  const params = useLocalSearchParams<{ date?: string; meal?: string }>();
  const [date, setDate] = useState(today);
  const [meal, setMeal] = useState<Meal>(() => currentMeal(settings, Date.now(), today, mealDayOff(today)) ?? 'Dinner');
  useEffect(() => {
    if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) setDate(params.date);
    if (params.meal === 'Breakfast' || params.meal === 'Lunch' || params.meal === 'Dinner') setMeal(params.meal);
  }, [params.date, params.meal]);
  const off = mealDayOff(date);
  const dayMeals = mealsOn(settings, off);
  // 這天不統計（例：假日不統計）時仍可看別的餐別，只是不提醒
  const shownMeal = dayMeals.includes(meal) ? meal : dayMeals[0] ?? (allMeals(settings).includes(meal) ? meal : allMeals(settings)[0] ?? 'Dinner');
  const view = useMemo(() => mealView(sync, date, shownMeal), [sync, date, shownMeal]);
  const names = useMemo(() => memberNames(sync), [sync]);
  const state = mealReplyState(date, settings, Date.now(), today, shownMeal);
  const { reply, sheet } = useMealReply();
  const tone = useStatusTone();
  const iCook = !!me && settings.cooks.includes(me.id);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const statsOn = mealStatsOn(sync);
  const autoOn = names.size > 1;
  const [habitOpen, setHabitOpen] = useState(false);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[3] }} testID="meals">
        <ModuleHeader
          title={date === today && shownMeal === 'Dinner' ? '今晚吃飯' : `${MEAL_LABEL[shownMeal]}吃飯`}
          right={<Pressable accessibilityRole="button" accessibilityLabel="用餐設定" onPress={() => setSettingsOpen(true)} hitSlop={8} testID="meal-settings-open"><Icon name="settings" size={22} color={t.c.ink2} /></Pressable>}
        />
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
          <Chip role="radio" label="今天" selected={date === today} onPress={() => setDate(today)} testID="meal-day-today" />
          <Chip role="radio" label="明天" selected={date === addDays(today, 1)} onPress={() => setDate(addDays(today, 1))} testID="meal-day-tomorrow" />
        </View>
        {statsOn && dayMeals.length > 1 ? <SegmentedControl value={shownMeal} options={dayMeals.map((m) => ({ value: m, label: MEAL_LABEL[m] }))} onChange={setMeal} testID="meal-kind" /> : null}
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="meal-deadline">
          {formatDate(date)}{off ? '（假日）' : ''}{statsOn ? '・' : ''}{!statsOn ? '' : !dayMeals.length ? `${off ? '假日' : '平日'}不統計用餐，可在右上角設定` : state === 'open' ? `${cutoffOf(settings, shownMeal)} 前回覆` : state === 'afterCutoff' ? '已截止・改變回覆會通知掌廚' : '已過'}
        </Text>

        {!statsOn ? (
          <Card testID="meal-off">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>用餐統計還沒開啟</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{settings.enabled === false ? '管理者已關閉，不會提醒回覆。' : '家裡還沒有其他成員加入，先不統計也不提醒；邀請家人加入後會自動開啟。'}</Text>
            {me?.role === 'Admin' ? <Button label="開啟用餐統計" size="sm" variant="outline" onPress={() => {
              const m = mutations.saveMealSettings(sync, { enabled: true });
              if (typeof m === 'string') return toast.show({ message: m });
              mutate(m);
              toast.show({ message: '已開啟用餐統計', onUndo: async () => mutate(m.undo) });
            }} testID="meal-enable" /> : null}
          </Card>
        ) : null}
        {statsOn ? (<>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          {([['Eat', '回來吃', view.eat], ['Late', '晚到', view.late], ['Skip', '不吃', view.skip]] as const).map(([s, label, n]) => (
            <View key={s} style={{ flex: 1, alignItems: 'center', paddingVertical: t.space[2], borderRadius: t.radius.md, backgroundColor: tone(s).bg }} testID={`meal-count-${s}`}>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{label}</Text>
              <Text style={[t.type.title, { color: tone(s).fg }]}>{n}</Text>
            </View>
          ))}
        </View>

        {iCook || !settings.cooks.length ? (
          <Card testID="meal-cook">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="meal-cook-line">{cookLine(view)}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>
              {settings.cooks.length ? '你是掌廚・截止後有人改變回覆會通知你' : '在右上角設定掌廚成員，截止後有人改變回覆會通知他'}
            </Text>
          </Card>
        ) : null}

        <Card testID="meal-members">
          {view.rows.map((r) => {
            const mine = r.memberId === me?.id;
            const name = names.get(r.memberId) ?? '家人';
            const sub = [settings.cooks.includes(r.memberId) ? '掌廚' : null, r.source === 'habit' ? '依習慣' : r.source === 'none' ? '尚未回覆' : null, r.note].filter(Boolean).join('・');
            return (
              <View key={r.memberId} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: t.space[1] }} testID={`meal-row-${name}`}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: t.c.plansTint, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={[t.type.caption, { color: t.c.plansStrong, fontWeight: '700' }]}>{name.slice(0, 1)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>{name}{mine ? '（我）' : ''}</Text>
                  {sub ? <Text style={[t.type.micro, { color: t.c.muted }]}>{sub}</Text> : null}
                </View>
                <ReplyChips status={r.status} arriveAt={r.arriveAt} onPick={mine && state !== 'closed' ? (s) => reply(date, shownMeal, s) : undefined} testID={`meal-${name}`} />
              </View>
            );
          })}
        </Card>
        </>) : null}

        <MealRounds />
        {me ? (
          <Section title="我的習慣" icon="calendar" testID="meal-habit" right={<Pressable accessibilityRole="button" onPress={() => setHabitOpen(true)} hitSlop={8} testID="meal-habit-open"><Text style={[t.type.control, { color: t.accent }]}>設定</Text></Pressable>}>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{habitText(mealHabits(sync).find((h) => h.memberId === me.id)?.rules ?? [])}</Text>
          </Section>
        ) : null}
        <Text style={[t.type.micro, { color: t.c.muted }]}>回覆全家看得到；推播提醒會在截止前 30 分鐘送給還沒回覆的人。</Text>
      </ScrollView>
      {sheet}
      <MealSettingsSheet visible={settingsOpen} settings={settings} onClose={() => setSettingsOpen(false)} onSave={(next) => {
        const m = mutations.saveMealSettings(sync, next);
        if (typeof m === 'string') return m;
        mutate(m);
        toast.show({ message: '已更新用餐設定', onUndo: async () => mutate(m.undo) });
        setSettingsOpen(false);
        return null;
      }} names={names} canEdit={me?.role === 'Admin'} autoOn={autoOn} />
      {me ? <HabitSheet visible={habitOpen} meals={allMeals(settings)} rules={mealHabits(sync).find((h) => h.memberId === me.id)?.rules ?? []} onClose={() => setHabitOpen(false)} onSave={(rules) => {
        const m = mutations.saveMealHabit(sync, me.id, rules);
        if (typeof m === 'string') return m;
        mutate(m);
        toast.show({ message: '已更新我的用餐習慣', onUndo: async () => mutate(m.undo) });
        setHabitOpen(false);
        return null;
      }} /> : null}
    </SafeAreaView>
  );
}

function habitText(rules: MealHabitRule[]): string {
  if (!rules.length) return '還沒設定。例：週二、四補習，晚餐晚到 20:30。沒回覆時會先帶入習慣。';
  return rules.map((r) => `週${WEEK[r.weekday]}${MEAL_LABEL[r.meal]}${r.status === 'Late' ? `晚到 ${r.arriveAt}` : MEAL_STATUS_LABEL[r.status]}`).join('、');
}

function MealSettingsSheet({ visible, settings, onClose, onSave, names, canEdit, autoOn }: { visible: boolean; settings: MealSettings; onClose: () => void; onSave: (s: MealSettings) => string | null; names: Map<string, string>; canEdit: boolean; /** 沒設定時的預設：有其他成員加入才開 */ autoOn: boolean }) {
  const t = useTheme();
  const [form, setForm] = useState(settings);
  const [error, setError] = useState<string>();
  useEffect(() => { if (visible) { setForm(settings); setError(undefined); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="用餐設定" testID="meal-settings" footer={canEdit ? <Button label="儲存" onPress={() => setError(onSave(form) ?? undefined)} block testID="meal-settings-save" /> : undefined}>
      <View style={{ gap: t.space[3] }}>
        {!canEdit ? <Text style={[t.type.caption, { color: t.c.muted }]}>家庭設定由管理者調整。</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>用餐統計</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{form.enabled == null ? '自動：家裡有其他成員加入才開啟' : '關閉後不統計、不提醒回覆'}</Text>
          </View>
          <Switch value={form.enabled ?? autoOn} disabled={!canEdit} onValueChange={(v) => setForm({ ...form, enabled: v })} accessibilityLabel="用餐統計" testID="meal-set-enabled" />
        </View>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>平日要統計的餐別</Text>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          {MEALS.map((m) => <Chip key={m} label={MEAL_LABEL[m]} selected={form.meals.includes(m)} onPress={canEdit ? () => setForm({ ...form, meals: toggle(form.meals, m) }) : undefined} testID={`meal-set-${m}`} />)}
        </View>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>假日要統計的餐別</Text>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          {MEALS.map((m) => <Chip key={m} label={MEAL_LABEL[m]} selected={form.holidayMeals.includes(m)} onPress={canEdit ? () => setForm({ ...form, holidayMeals: toggle(form.holidayMeals, m) }) : undefined} testID={`meal-set-h-${m}`} />)}
        </View>
        <Text style={[t.type.caption, { color: t.c.muted }]}>假日＝週末、國定假日與彈性放假，補班日算平日（有辦公日曆資料時才認得國定假日）。都不選＝那天不統計。</Text>
        {allMeals(form).map((m) => (
          <FormField key={m} label={`${MEAL_LABEL[m]}截止時間`} value={m === 'Dinner' ? form.cutoff : form.cutoffs[m] ?? ''} editable={canEdit} placeholder={DEFAULT_MEAL_CUTOFF[m]} testID={m === 'Dinner' ? 'meal-set-cutoff' : `meal-set-cutoff-${m}`}
            onChangeText={(v) => setForm(m === 'Dinner' ? { ...form, cutoff: v } : { ...form, cutoffs: v.trim() ? { ...form.cutoffs, [m]: v.trim() } : Object.fromEntries(Object.entries(form.cutoffs).filter(([k]) => k !== m)) })} />
        ))}
        {error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="meal-set-error">{error}</Text> : null}
        <Text style={[t.type.label, { color: t.c.ink2 }]}>掌廚成員（可多人）</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {[...names].map(([id, name]) => <Chip key={id} label={name} selected={form.cooks.includes(id)} onPress={canEdit ? () => setForm({ ...form, cooks: toggle(form.cooks, id) }) : undefined} testID={`meal-cook-${name}`} />)}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>沒回覆時依習慣計入人數</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>關閉後，沒回覆的人不計入份量</Text>
          </View>
          <Switch value={form.useHabits} disabled={!canEdit} onValueChange={(v) => setForm({ ...form, useHabits: v })} accessibilityLabel="沒回覆時依習慣計入人數" testID="meal-set-habits" />
        </View>
      </View>
    </BottomSheet>
  );
}

function HabitSheet({ visible, meals, rules, onClose, onSave }: { visible: boolean; meals: Meal[]; rules: MealHabitRule[]; onClose: () => void; onSave: (r: MealHabitRule[]) => string | null }) {
  const t = useTheme();
  const [form, setForm] = useState(rules);
  const [error, setError] = useState<string>();
  useEffect(() => { if (visible) { setForm(rules); setError(undefined); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const get = (wd: number, m: Meal) => form.find((r) => r.weekday === wd && r.meal === m);
  const set = (wd: number, m: Meal, status: MealStatus | null, arriveAt?: string) => {
    const rest = form.filter((r) => !(r.weekday === wd && r.meal === m));
    setForm(status ? [...rest, { weekday: wd, meal: m, status, arriveAt: status === 'Late' ? arriveAt ?? get(wd, m)?.arriveAt ?? '20:00' : null }] : rest);
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title="我的用餐習慣" testID="meal-habit-sheet" footer={<Button label="儲存" onPress={() => setError(onSave(form) ?? undefined)} block testID="meal-habit-save" />}>
      <View style={{ gap: t.space[3] }}>
        <Text style={[t.type.caption, { color: t.c.muted }]}>沒回覆時先帶入；當天回覆會蓋過習慣。再按一次可取消。</Text>
        {error ? <Text style={[t.type.caption, { color: t.c.danger }]}>{error}</Text> : null}
        {WEEK_ORDER.map((wd) => meals.map((m) => {
          const r = get(wd, m);
          return (
            <View key={`${wd}-${m}`} style={{ gap: t.space[1] }}>
              <Text style={[t.type.label, { color: t.c.ink2 }]}>週{WEEK[wd]}{meals.length > 1 ? MEAL_LABEL[m] : ''}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1] }}>
                {(['Eat', 'Late', 'Skip'] as const).map((s) => <Chip key={s} role="radio" label={MEAL_STATUS_LABEL[s]} selected={r?.status === s} onPress={() => set(wd, m, r?.status === s ? null : s)} testID={`habit-${wd}-${m}-${s}`} />)}
                {r?.status === 'Late' ? LATE_TIMES.map((x) => <Chip key={x} role="radio" label={x} selected={r.arriveAt === x} onPress={() => set(wd, m, 'Late', x)} testID={`habit-${wd}-${m}-at-${x}`} />) : null}
              </View>
            </View>
          );
        }))}
      </View>
    </BottomSheet>
  );
}
