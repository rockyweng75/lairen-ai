import { cookLine, currentMeal, cutoffOf, MEAL_TONIGHT, mealReplyState } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Card } from '../../../components';
import { Icon } from '../../../components/Icon';
import { mealDayOff, mealSettingsOf, mealView } from '../meals';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { useTheme } from '../../../theme';
import { ReplyChips, useMealReply } from './MealReply';

/**
 * 今天頁的用餐卡（#80 ①）：吃／晚到／不吃人數、自己一鍵回覆；掌廚者另外看到「準備 N 人份」。
 * #63 今天頁統一前放在倉管首頁（現在的今天頁）。
 */
export function MealTodayCard() {
  const t = useTheme();
  const router = useRouter();
  const { sync, me } = useSession();
  const today = useToday();
  const settings = mealSettingsOf(sync);
  const meal = currentMeal(settings, Date.now(), today, mealDayOff(today));
  const view = useMemo(() => (meal ? mealView(sync, today, meal) : null), [sync, today, meal]);
  const { reply, sheet } = useMealReply();
  // 今天沒有要確認的餐（例：假日不統計）不顯示
  if (!me || !meal || !view) return null;
  const mine = view.rows.find((r) => r.memberId === me.id);
  const state = mealReplyState(today, settings, Date.now(), today, meal);
  return (
    <Card testID="home-meal">
      <Pressable accessibilityRole="button" onPress={() => router.push(`/plans/meals?date=${today}&meal=${meal}` as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }} testID="home-meal-open">
        <Icon name="dining" size={20} color={t.c.plansStrong} />
        <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{MEAL_TONIGHT[meal]}吃飯</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="home-meal-counts">吃 {view.eat}・晚到 {view.late}・不吃 {view.skip}</Text>
      </Pressable>
      {settings.cooks.includes(me.id) ? <Text style={[t.type.caption, { color: t.c.plansStrong }]} testID="home-meal-cook">{cookLine(view)}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]}>{mine?.source === 'reply' ? '我已回覆' : mine?.source === 'habit' ? '依習慣・可改' : state === 'open' ? `${cutoffOf(settings, meal)} 前回覆` : '還沒回覆'}</Text>
        <ReplyChips status={mine?.status ?? null} arriveAt={mine?.arriveAt ?? null} onPick={(s) => reply(today, meal, s, true)} testID="home-meal" />
      </View>
      {sheet}
    </Card>
  );
}
