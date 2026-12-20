import {
  addDays, affected, buildSuggestions, cachedDraws, checkPeriod, claimWindow, DEFAULT_SUGGEST_PREFS, EMPTY_SUGGEST_MEMORY, filterTips, lifeTips, longHolidays, cachedCalendar, normalizeSuggestPrefs, oilHistory, oilView,
  periodLabel, SUSPENSION_LABEL, suspensionHash, todayTaipei, warrantyState, weatherKey, fetchWeather, type LifeTip, type LoanSources, type Forecast, type Role, type Suggestion, type SuggestFact,
  type SuggestMemory, type SuggestPrefs, type Suspension, NO_LOANS,
} from '@home/shared';
import { itemViews, type AssetRow } from '../modules/inventory/data';
import { lifeEvents, lifeFetcher, loadClaimed, loadLifeSettings, localInvoices, stockList } from '../modules/life/data';
import { isModuleOn } from './modules';
import { myNotifications } from './notifications';
import { persist } from './persist';
import { liveRows, type SyncState } from './sync';
import type { LockKey } from './moduleLock';
import type { PrivateOpener } from '../modules/ledger/bills';
import { cutoffOf, MEAL_TONIGHT, mealCutoffAt, mealsOn, type MealAsk } from '@home/shared';
import { mealDayOff, mealSettingsOf, mealStatsOn, mealView } from '../modules/plans/meals';
import { daysLeftLabel, nthLabel } from '@home/shared';
import { anniversaryViews } from '../modules/plans/anniversaries';

/** 紀念日快到（#80）：7 天內（含當天）；一鍵開紀念日頁準備（加採購、記帳要再確認） */
export function anniversaryFacts(s: SyncState, today: string): SuggestFact[] {
  return anniversaryViews(s, today).filter((a) => a.next && a.next.daysLeft <= 7).map((a) => ({
    source: `anniv:${a.id}`, kind: 'plan' as const, title: `${a.name}${daysLeftLabel(a.next!.daysLeft) === '今天' ? '就是今天' : daysLeftLabel(a.next!.daysLeft)}`,
    body: [nthLabel(a.kind, a.next!.nth), a.giftBudget ? `禮物預算 NT$ ${a.giftBudget.toLocaleString('en-US')}` : null, '可加採購蛋糕、禮物'].filter(Boolean).join('・'),
    due: a.next!.date, day: a.next!.date, href: `/anniversaries?open=${a.id}`, actionLabel: '準備',
  }));
}

/** 用餐確認未回（#80）：今天還沒截止、我還沒回覆（也沒有可依的習慣）的餐 */
export function mealAsks(s: SyncState, memberId: string, nowMs: number): MealAsk[] {
  const today = todayTaipei(new Date(nowMs));
  const st = mealSettingsOf(s);
  const out: MealAsk[] = [];
  if (!mealStatsOn(s)) return out;
  for (const meal of mealsOn(st, mealDayOff(today))) {
    const cutoff = cutoffOf(st, meal);
    if (nowMs >= mealCutoffAt(today, cutoff)) continue;
    const row = mealView(s, today, meal).rows.find((r) => r.memberId === memberId);
    if (!row || row.source !== 'none') continue;
    out.push({ key: `meal:${today}:${meal}:${memberId}`, date: today, meal, title: `${MEAL_TONIGHT[meal]}在家吃嗎？`, body: `${cutoff} 截止・掌廚要知道準備幾人份` });
  }
  return out;
}

/**
 * 主動提醒（＃109）App 端：把這台裝置看得到的資料整理成快照交給 @home/shared 的建議引擎，
 * 設定（suggest.prefs）與「已處理／稍後／推播過」（suggest.memory.<家庭>.<成員>）只存在裝置，不同步。
 */

export const SUGGEST_PREFS_KEY = 'suggest.prefs';
export const suggestMemoryKey = (household: string, member: string) => `suggest.memory.${household}.${member}`;

export async function loadSuggestPrefs(): Promise<SuggestPrefs> {
  return normalizeSuggestPrefs(await persist.read<Partial<SuggestPrefs>>(SUGGEST_PREFS_KEY).catch(() => null));
}
export async function saveSuggestPrefs(p: SuggestPrefs): Promise<void> {
  await persist.write(SUGGEST_PREFS_KEY, p);
  prefListeners.forEach((cb) => cb(p));
}
const prefListeners = new Set<(p: SuggestPrefs) => void>();
export const onSuggestPrefs = (cb: (p: SuggestPrefs) => void) => { prefListeners.add(cb); return () => { prefListeners.delete(cb); }; };

export async function loadSuggestMemory(household: string, member: string): Promise<SuggestMemory> {
  const m = await persist.read<Partial<SuggestMemory>>(suggestMemoryKey(household, member)).catch(() => null);
  return { handled: m?.handled ?? {}, snoozed: m?.snoozed ?? {}, pushed: m?.pushed ?? {} };
}
export async function saveSuggestMemory(household: string, member: string, m: SuggestMemory): Promise<void> {
  await persist.write(suggestMemoryKey(household, member), m);
  memListeners.forEach((cb) => cb(m));
}
const memListeners = new Set<(m: SuggestMemory) => void>();
export const onSuggestMemory = (cb: (m: SuggestMemory) => void) => { memListeners.add(cb); return () => { memListeners.delete(cb); }; };

export { DEFAULT_SUGGEST_PREFS, EMPTY_SUGGEST_MEMORY };

/** 保固快到期（30 天內、未關閉保固提醒）：倉管「到期」頁同一套條件 */
export function warrantyFacts(s: SyncState, today: string): SuggestFact[] {
  const items = new Map(itemViews(s).map((i) => [i.id, i]));
  const out: SuggestFact[] = [];
  for (const a of liveRows<AssetRow>(s, 'asset')) {
    const item = items.get(a.itemId);
    if (!item || !a.warrantyUntil || a.warrantyReminderOff || a.status === 'Disposed' || a.status === 'Sold') continue;
    if (warrantyState(a.warrantyUntil, today) !== 'expiring' || a.warrantyUntil > addDays(today, 30)) continue;
    out.push({ source: `wty:${a.id}`, kind: 'care', title: `${item.name}保固快到期`, body: `${Number(a.warrantyUntil.slice(5, 7))}/${Number(a.warrantyUntil.slice(8))} 到期・要延長保固可以趁現在`, due: a.warrantyUntil, href: `/asset/${item.id}`, actionLabel: '查看設備' });
  }
  return out;
}

export interface LifeSuggestInput { tips: LifeTip[]; facts: SuggestFact[]; forecast: Forecast | null }
export const NO_LIFE: LifeSuggestInput = { tips: [], facts: [], forecast: null };

/**
 * 生活資訊的建議來源：只讀快取（不發請求）。「和你家有關」提醒（降雨、油價、空品…，依生活資訊設定隱藏的類別）、
 * 停班停課公告、發票中獎（只比對這台裝置看得到的發票）。
 */
export async function loadLifeSuggestInput(s: SyncState, me: string | null, visible: (k: LockKey) => boolean, nowMs = Date.now()): Promise<LifeSuggestInput> {
  if (!isModuleOn(s, 'life')) return NO_LIFE;
  const on = (k: 'inventory' | 'plans' | 'ledger') => isModuleOn(s, k) && visible(k);
  const today = todayTaipei(new Date(nowMs));
  try {
    const settings = await loadLifeSettings();
    const home = settings.locations[0];
    const forecast = home ? (await fetchWeather(lifeFetcher, home, 'cacheOnly'))?.data ?? null : null;
    const oil = oilView(await oilHistory(lifeFetcher), today);
    const holidays = longHolidays(await cachedCalendar(lifeFetcher, nowMs));
    const tips = filterTips(lifeTips({ forecast, today, events: on('plans') ? lifeEvents(s, today) : [], items: on('inventory') ? stockList(s) : [], oil, fuel: settings.fuel ?? null, holidays }), settings.hiddenTips);
    const facts: SuggestFact[] = [];
    const sus = (await lifeFetcher.cached<Suspension>('suspension'))?.data ?? null;
    const hit = sus?.active ? affected(sus) : [];
    if (sus && hit.length) facts.push({ source: `life:suspension:${suspensionHash(sus)}`, kind: 'life', title: `停班停課公告・${hit.length} 縣市`, body: hit.slice(0, 3).map((e) => `${e.county}${SUSPENSION_LABEL[e.status]}`).join('、'), href: '/life/suspension', urgency: 90 });
    if (on('ledger') && on('inventory')) {
      const claimed = await loadClaimed();
      const invoices = localInvoices(s, me);
      for (const d of await cachedDraws(lifeFetcher)) {
        const open = checkPeriod(d, invoices).wins.filter((w) => !claimed[w.id]);
        const to = claimWindow(d.period).to;
        if (!open.length || today > to) continue;
        const total = open.reduce((n, w) => n + w.amount, 0);
        facts.push({ source: `life:invoice:${d.period}`, kind: 'life', title: `發票中獎 ${open.length} 張・共 $${total.toLocaleString('en-US')}`, body: `${periodLabel(d.period)}，領獎到 ${to.replace(/-/g, '/')}`, href: '/life/invoice', due: to, day: d.period, personal: open.some((w) => w.personal) });
      }
    }
    return { tips, facts, forecast };
  } catch {
    return NO_LIFE;
  }
}

/** 已在採購清單（待買）的物品 */
export const shoppingItemIds = (s: SyncState) => liveRows<{ itemId: string | null; status: string }>(s, 'shopping').filter((r) => r.itemId && r.status === 'Pending').map((r) => r.itemId!);

/**
 * 這個人的所有建議（還沒套用「已處理／稍後／不要再提醒」與上鎖遮蔽）：
 * 通知中心推導的通知（對象、模組開關、通知中心的完成／略過都已套用）＋保固＋生活資訊。
 */
export function suggestionsFor(s: SyncState, me: { id: string; role: Role }, nowMs: number, loans: LoanSources = NO_LOANS, life: LifeSuggestInput = NO_LIFE, plansVisible = true, open: PrivateOpener | null = null): Suggestion[] {
  const d = new Date(nowMs);
  const today = todayTaipei(d);
  const inv = isModuleOn(s, 'inventory');
  return buildSuggestions({
    today,
    notices: myNotifications(s, me, today, d.toISOString(), loans, open),
    shoppingItemIds: shoppingItemIds(s),
    plansOn: isModuleOn(s, 'plans') && plansVisible,
    lifeTips: life.tips,
    facts: [...(inv ? warrantyFacts(s, today) : []), ...life.facts, ...(isModuleOn(s, 'plans') && plansVisible ? anniversaryFacts(s, today) : [])],
    mealAsks: isModuleOn(s, 'plans') && plansVisible ? mealAsks(s, me.id, nowMs) : [],
  });
}
