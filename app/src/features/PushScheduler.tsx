import { afterQuiet, CATEGORY_MODULE, messagePushes, planDeliveries, planSuggestionPushes, pruneSuggestMemory, suggestPushId, todayTaipei, upcomingPushes } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { Meal } from '@home/shared';
import { mutations } from '../data/mutations';
import { lifePushes, lifePushes49, onLifeChange } from '../modules/life/data';
import { isModuleOn } from '../data/modules';
import { myNotifications, myUpcomingReminders, prefsOf } from '../data/notifications';
import { onPushOpen, pushSupported, schedulePushes } from '../data/notifyPush';
import { persist } from '../data/persist';
import { useSession } from '../data/session';
import { coreLockOfPushKey, maskPush, type LockKey } from '../data/moduleLock';
import { keepPushRecord, moduleOfPushKey } from '../modules/registry';
import { MODULE_UI } from '../modules/ui';
import { useModuleLocks } from './AppLock';
import { loanSources } from '../modules/inventory/circles';
import { loadMessagePushPrefs, memberList, messageReads, messageRows, onMessagePushPrefs } from '../data/messages';
import { loadBillCalendar } from '../modules/ledger/billCalendar';
import { useCircles } from '../modules/inventory/components/circles/useCircles';
import { loadLifeSuggestInput, loadSuggestMemory, loadSuggestPrefs, onSuggestPrefs, saveSuggestMemory, suggestionsFor } from '../data/suggest';

type Sent = Record<string, number>;

/**
 * 依通知與個人偏好排定本機推播。已排定且時間已過的視為已送出，之後不重送；
 * 資料或規則改變時 2 秒後重排（全部取消後重排：完成、刪除、延後的待辦不會再推）。
 * 家庭計劃提醒與車輛預約另外預排未來 14 天內的（App 關著也會準時送），只排給這台裝置的成員。
 * 生活資訊（#46）的降雨、大雨強風提醒由快取的早上預報計算，排在摘要時間，同一天同一種只送一次。
 * 點推播依每則的網址開畫面（待辦開待辦、預約開調配），沒有網址開通知中心。
 */
export function PushScheduler() {
  const { sync, me, household, openPrivate } = useSession();
  // #94：上鎖模組的推播內容改成通用文字（鎖定畫面看得到，與 App 內是否解鎖無關）
  const lockSettings = useModuleLocks().settings;
  // issue 112 親友圈借用到期與申請（圈資料只在這台裝置）
  const { circles, cache } = useCircles();
  const router = useRouter();
  // #80 推播內直接回答用餐（吃／不吃）：不開 App，寫入自己的回覆
  const { mutate } = useSession();
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const meRef = useRef(me);
  meRef.current = me;
  useEffect(() => onPushOpen((url, answer) => {
    if (answer) {
      const [, date, meal, memberId] = answer.id.split(':');
      const m = mutations.replyMeal(syncRef.current, { date, meal: meal as Meal, memberId, status: answer.action === 'eat' ? 'Eat' : 'Skip' }, Date.now(), todayTaipei(), meRef.current?.id ?? null);
      if (typeof m !== 'string') mutate(m);
      return;
    }
    router.push((url ?? '/notifications') as never);
  }), [router, mutate]);
  // 生活資訊快取更新（天氣）後重排
  const [lifeTick, setLifeTick] = useState(0);
  useEffect(() => onLifeChange(() => setLifeTick((n) => n + 1)), []);
  // ＃109 建議設定改變（開關推播、類別）後重排
  useEffect(() => onSuggestPrefs(() => setLifeTick((n) => n + 1)), []);
  // 家庭訊息推播開關改變後重排
  useEffect(() => onMessagePushPrefs(() => setLifeTick((n) => n + 1)), []);
  // 模組的推播偏好改變後重排（例：issue 200 寵物推播開關）
  useEffect(() => {
    const offs = MODULE_UI.map((m) => m.push?.subscribe?.(() => setLifeTick((n) => n + 1)));
    return () => offs.forEach((off) => off?.());
  }, []);
  useEffect(() => {
    if (!pushSupported || !me || !household) return;
    const id = setTimeout(async () => {
      const key = `notify.sent.${household.id}.${me.id}`;
      const sent = (await persist.read<Sent>(key)) ?? {};
      const now = Date.now();
      const delivered = new Set(Object.entries(sent).filter(([, at]) => at <= now).map(([k]) => k));
      const d = new Date(now);
      await loadBillCalendar(now);
      const list = myNotifications(sync, me, todayTaipei(d), d.toISOString(), loanSources(sync, circles, cache), openPrivate);
      const { delivery, settings } = prefsOf(sync, me.id);
      const current = planDeliveries(list, delivery, settings, now, delivered);
      const taken = new Set([...delivered, ...list.map((n) => n.key)]);
      const lifeOn = isModuleOn(sync, 'life');
      const life = [...(await lifePushes(sync, lifeOn, settings, now, delivered)), ...(lifeOn ? (await lifePushes49(sync, me.id, now, delivered)).map((p) => ({ ...p, at: afterQuiet(p.at, settings) })) : [])];
      const reminders = myUpcomingReminders(sync, me, now, openPrivate);
      const moduleByKey = new Map<string, LockKey>([...list.map((n) => [n.key, n.module] as const), ...reminders.map((r) => [r.key, CATEGORY_MODULE[r.category]] as const)]);
      const moduleOf = (k: string) => moduleByKey.get(k) ?? moduleOfPushKey(k) ?? coreLockOfPushKey(k);
      const locked = new Set((lockSettings?.modules ?? []) as LockKey[]);
      // ＃109 主動建議（選用，預設關）：通知中心已排或已送的不重複；每類開關、每日上限、勿擾時段在 shared 計算
      const sPrefs = await loadSuggestPrefs();
      const sMem = await loadSuggestMemory(household.id, me.id);
      const sAll = sPrefs.push ? suggestionsFor(sync, me, now, loanSources(sync, circles, cache), await loadLifeSuggestInput(sync, me.id, (k) => !locked.has(k), now), true, openPrivate) : [];
      const sugPlan = planSuggestionPushes(sAll, sPrefs, sMem, now, { me: me.id, exclude: new Set([...taken, ...current.flatMap((p) => p.keys)]) });
      for (const sg of sAll) moduleByKey.set(suggestPushId(sg.key), sg.module);
      // issue 104-A 新訊息：別人傳的、未讀、還沒送過（勿擾時段後才送；私訊不顯示內容）
      const msgNames = new Map(memberList(sync).map((m) => [m.id, m.displayName]));
      const msgs = messagePushes(messageRows(sync), messageReads(sync), me.id, now, delivered, (id) => msgNames.get(id) ?? '家人', await loadMessagePushPrefs()).map((p) => ({ ...p, at: afterQuiet(p.at, settings) }));
      // 模組自己的推播（issue 248；例：issue 200 寵物生病、病倒的預排推播），模組停用時不排
      const sentDone = Object.fromEntries(Object.entries(sent).filter(([, at]) => at <= now));
      const modulePlan = (await Promise.all(MODULE_UI.filter((m) => m.push && isModuleOn(sync, m.key)).map((m) => m.push!.plan({ sync, meId: me.id, now, sent: sentDone, afterQuiet: (ms) => afterQuiet(ms, settings) }).catch(() => [])))).flat();
      const plan = [...current, ...upcomingPushes(reminders, delivery, settings, now, taken), ...life, ...sugPlan, ...msgs, ...modulePlan].sort((a, b) => a.at - b.at).map((p) => maskPush(p, moduleOf, locked));
      // 建議推播的紀錄只存在裝置（每日上限依已送出的計算）
      if (sPrefs.push) {
        const pushed = Object.fromEntries(Object.entries(sMem.pushed).filter(([, at]) => at <= now));
        for (const p of sugPlan) pushed[p.id] = p.at;
        await saveSuggestMemory(household.id, me.id, pruneSuggestMemory({ ...sMem, pushed }, new Set(sAll.map((x) => x.key)), todayTaipei(d), now));
      }
      await schedulePushes(plan);
      // 只記已送出且通知還在的（還沒到的預排推播下次重算，不先記成已送出）
      const next: Sent = Object.fromEntries(Object.entries(sent).filter(([k, at]) => at <= now && (list.some((n) => n.key === k) || keepPushRecord(k, at, now) || (k.startsWith('msg:') && now - at < 3 * 86400000))));
      for (const p of plan) for (const k of p.keys) next[k] = p.at;
      await persist.write(key, next);
    }, 2000);
    return () => clearTimeout(id);
  }, [sync, me, household, lifeTick, lockSettings, circles, cache, openPrivate]);
  return null;
}
