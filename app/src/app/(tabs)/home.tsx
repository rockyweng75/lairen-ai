import { aiTaskLabel, aiTaskRoute, buildTodayPending, formatNtd, loanCandidates, maskTodayPending, ONBOARDING_TASK_KEYS, ONBOARDING_TASK_LABEL, pendingPage, quickActions, SUGGEST_MAX_CARDS, type ModuleKey, type QuickActionKey, type TodayPending } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { NotifyBell } from '../../features/NotifyBell';
import { MessageButton } from '../../features/MessageButton';
import { Badge, BottomSheet, Button, Card, DateField, EmptyState, FormField, isIsoDate, ModuleHeader, Notice, Screen, useToast, type BadgeTone } from '../../components';
import { formatDate } from '../../components/DateField';
import { itemViews } from '../../modules/inventory/data';
import { entryViews, type EntryView } from '../../modules/ledger/data';
import { mutations } from '../../data/mutations';
import { getRow, liveRows } from '../../data/sync';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { isModuleOn } from '../../data/modules';
import { useModuleVisible } from '../../features/ModuleLock';
import { lockedPendingText, type LockKey } from '../../data/moduleLock';
import { nextTrip } from '../../modules/plans/data';
import { mealStatsOn } from '../../modules/plans/meals';
import { Icon, type IconName } from '../../components/Icon';
import { useToday } from '../../data/today';
import { collectTodayPending } from '../../data/todayPage';
import { QuickEntrySheet } from '../../features/QuickEntrySheet';
import { QuickUseSheet } from '../../modules/inventory/components/QuickUseSheet';
import { BatchExpirySheet } from '../../modules/inventory/components/BatchExpirySheet';
import { useQuickRecord } from '../../modules/inventory/components/useQuickRecord';
import { loanSources } from '../../modules/inventory/circles';
import { rulesOf } from '../../data/notifications';
import { useCircles } from '../../modules/inventory/components/circles/useCircles';
import { SuggestCardsView, useSuggestions } from '../../features/SuggestCards';
import { PayBillSheet, useBills } from '../../modules/ledger/components/BillSheets';
import { type BillDue } from '@home/shared';
import { MealTodayCard } from '../../modules/plans/components/MealTodayCard';
import { TodaySummaryCards } from '../../features/TodaySummaryCards';
import { MODULE_UI } from '../../modules/ui';
import { ModuleUnlockSheet } from '../../features/ModuleLock';
import { useAiTask } from '../../features/useGuides';

const TASK_ROUTE: Partial<Record<string, string>> = { spaces: '/items?view=locations', itemQty: '/quantities', invite: '/household' };
const TASKS = ONBOARDING_TASK_KEYS.filter((k) => k !== 'carrier');
const WEEK = '日一二三四五六';
const dateLabel = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;

const QUICK: Record<QuickActionKey, { icon: IconName; label: string; testID: string; tone: 'inventory' | 'ledger' | 'plans' | 'vehicle' | 'neutral' }> = {
  use: { icon: 'minus', label: '用掉', testID: 'home-quick-use', tone: 'inventory' },
  entry: { icon: 'wallet', label: '記帳', testID: 'home-quick-entry', tone: 'ledger' },
  shopping: { icon: 'shopping', label: '加採購', testID: 'home-quick-shopping', tone: 'inventory' },
  scan: { icon: 'scan', label: '掃描', testID: 'home-scan', tone: 'neutral' },
  stockIn: { icon: 'add', label: '入庫', testID: 'home-quick-stockin', tone: 'inventory' },
  todo: { icon: 'todo', label: '加待辦', testID: 'home-quick-todo', tone: 'plans' },
  logService: { icon: 'service', label: '記保養', testID: 'home-quick-service', tone: 'vehicle' },
};

const KIND_ICON: Record<TodayPending['kind'], IconName> = {
  suspension: 'warning', stockIssue: 'warning', bill: 'tax', loan: 'family', restock: 'shopping', low: 'lowStock', expiring: 'expiry', todo: 'todo', trip: 'shopping', maintenance: 'service', expiryMissing: 'expiry', pendingAmount: 'receipt', missingDoc: 'document',
};

/** 舊版首頁區塊的 testID（e2e 沿用）：同類第一筆掛在列上 */
const KIND_TESTID: Partial<Record<TodayPending['kind'], string>> = {
  stockIssue: 'home-stock-issues', bill: 'home-bills', loan: 'home-loans', restock: 'home-restock', low: 'home-low', expiryMissing: 'home-expiry-missing', pendingAmount: 'home-pending-amount', expiring: 'home-expiring', todo: 'home-todo', trip: 'home-trip', suspension: 'home-suspension',
};

/**
 * 今天（#63，跨模組首頁）：標題＋日期＋家庭名稱與同步狀態；快速動作（模組未開或上鎖時補位）；
 * 建議卡（＃109，最多 3 張）；用餐（#80）；待處理（依急迫排序最多 5 筆＋「全部」，不重複建議卡）；模組摘要卡。
 * 上鎖且還沒解鎖的模組不列內容（只寫「家計簿有 2 筆待處理・已上鎖」），摘要卡只寫「已上鎖」。
 */
export default function Today() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate, me, openPersonal, sealPersonal, deviceRevoked } = useSession();
  const today = useToday();
  const visible = useModuleVisible();
  const on = (m: ModuleKey) => isModuleOn(sync, m);
  const usable = (m: ModuleKey) => on(m) && visible(m as LockKey);
  const quick = useQuickRecord({ aboveNav: true });
  const aiTask = useAiTask();
  const [quickSheet, setQuickSheet] = useState<'use' | 'entry' | 'expiry' | null>(null);
  const [amountFor, setAmountFor] = useState<EntryView | null>(null);
  const [amount, setAmount] = useState('');
  const [paying, setPaying] = useState<BillDue | null>(null);
  const [expiryFor, setExpiryFor] = useState<{ batchId: string; name: string } | null>(null);
  const [expiry, setExpiry] = useState('');
  const [expiryError, setExpiryError] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const [unlock, setUnlock] = useState<LockKey | null>(null);
  const show = (o: Parameters<typeof toast.show>[0]) => toast.show({ aboveNav: true, ...o });

  // 主動提醒（＃109）：同一份建議給建議卡與待處理去重
  const sg = useSuggestions();
  // #80 用餐卡顯示時，同一餐的用餐詢問建議不重複出現（用餐卡就能一鍵回覆）
  const mealCard = !!me && isModuleOn(sync, 'plans') && visible('plans') && mealStatsOn(sync);
  const skipSuggest = useMemo(() => (mealCard ? (s: { source: string }) => s.source.startsWith('meal:') : undefined), [mealCard]);
  const suggested = useMemo(() => (skipSuggest ? sg.shown.filter((s) => !skipSuggest(s)) : sg.shown).slice(0, SUGGEST_MAX_CARDS).map((s) => s.source), [sg.shown, skipSuggest]);
  const { circles, cache } = useCircles();
  const loans = useMemo(() => loanCandidates(loanSources(sync, circles, cache), today, rulesOf(sync).Loan.leadDays ?? 1), [sync, circles, cache, today]);
  const billData = useBills(today);
  const suspension = useMemo(() => {
    const f = sg.life.facts.find((x) => x.source.startsWith('life:suspension'));
    return f ? { source: f.source, title: f.title, body: f.body } : null;
  }, [sg.life.facts]);
  const raw = useMemo(() => collectTodayPending(sync, { today, me: me?.id ?? null, open: openPersonal, on, bills: billData.urgent, loans, suspension }), [sync, today, me?.id, openPersonal, billData.urgent, loans, suspension]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = useMemo(() => buildTodayPending(raw, { today, suggested }), [raw, today, suggested]);
  const hidden = useMemo(() => new Set((['inventory', 'ledger', 'plans', 'vehicle', 'life'] as ModuleKey[]).filter((m) => !visible(m as LockKey))), [visible]);
  const masked = useMemo(() => maskTodayPending(pending, hidden), [pending, hidden]);
  const page = pendingPage(masked.shown, expanded);
  const trip = useMemo(() => (usable('plans') ? nextTrip(sync) : null), [sync, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => new Map(itemViews(sync).map((i) => [i.id, i])), [sync]);

  const addRestock = (item: { id: string; name: string; baseUnit: string }) => {
    const lastIn = liveRows<{ itemId: string; type: string; inputQuantity: number; inputUnit: string; createdAt: string }>(sync, 'transaction').filter((x) => x.itemId === item.id && x.type === 'In').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
    const m = mutations.addShopping({ itemId: item.id, name: item.name, quantity: lastIn?.inputQuantity ?? 1, unit: lastIn?.inputUnit ?? item.baseUnit });
    mutate(m);
    show({ message: trip ? `已把「${item.name}」加到${formatDate(trip.due)}的「${trip.event.title}」` : `已把「${item.name}」加入採購清單`, onUndo: async () => mutate(mutations.deleteShopping(m.ids!.id)) });
  };

  /** 每筆右側的動作：就地處理（加採購、補效期、已繳、補金額、完成、補回），其他開詳情 */
  const act = (p: TodayPending) => {
    const r = p.ref ?? {};
    switch (p.kind) {
      case 'restock': case 'low': {
        const item = items.get(r.itemId);
        if (!item) return;
        return r.mode === 'restock' ? addRestock(item) : quick.addShopping(item);
      }
      case 'stockIssue': {
        const item = items.get(r.itemId);
        if (!item) return;
        const n = Number(r.shortage);
        mutate(mutations.fixShortage(r.batchId, item, n));
        return show({ message: `已補回「${item.name}」${n} ${item.baseUnit}` });
      }
      case 'expiryMissing':
        if (p.members) return setQuickSheet('expiry');
        setExpiry(''); setExpiryError(undefined);
        return setExpiryFor({ batchId: r.batchId, name: r.name });
      case 'bill': {
        const d = billData.urgent.find((x) => x.bill.id === r.billId && x.period === r.period);
        return d ? setPaying(d) : undefined;
      }
      case 'pendingAmount': {
        const e = entryViews(sync, me?.id ?? null, openPersonal).find((x) => x.id === r.entryId);
        if (!e) return;
        setAmount('');
        return setAmountFor(e);
      }
      case 'todo': {
        const m = mutations.completeTodo(r.eventId, r.date, me?.id ?? null);
        mutate(m);
        return show({ message: `已完成「${p.title}」`, onUndo: async () => mutate(mutations.uncompleteTodo(r.eventId, r.date)) });
      }
      default:
        if (p.href) router.push(p.href as never);
    }
  };

  // 開始使用清單：全部完成後自動收起；也可以手動隱藏
  const task = me ? getRow<{ done: string[]; hidden: boolean }>(sync, 'onboarding', me.id) : undefined;
  const done = new Set(task?.done ?? []);
  done.add('household');
  if (liveRows(sync, 'location').length) done.add('spaces');
  if (liveRows(sync, 'member').length > 1) done.add('invite');
  // issue 144「設定 AI 助手」：在這台判斷（自己的、家人分享的、本機 AI），不寫進同步的 onboarding；載入中先當完成，避免閃一下
  const aiDone = !aiTask || aiTask.kind === 'done';
  const taskTotal = TASKS.length + 1;
  const doneCount = TASKS.filter((k) => done.has(k)).length + (aiDone ? 1 : 0);
  const showTasks = on('inventory') && !task?.hidden && doneCount < taskTotal;
  // 全部完成後記成隱藏：之後家人被移出（邀請變回未完成）或換掉 AI 金鑰，清單也不會再跑出來
  const allDone = !!me && !!aiTask && on('inventory') && !task?.hidden && doneCount === taskTotal;
  useEffect(() => {
    if (allDone && me) mutate(mutations.onboarding(sync, me.id, { hidden: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone]);

  const saveExpiry = () => {
    if (!expiryFor) return;
    if (!isIsoDate(expiry)) return setExpiryError('請輸入正確的日期，例如 2027-06-01');
    mutate(mutations.updateBatch(expiryFor.batchId, { expiryDate: expiry }));
    show({ message: `已補上「${expiryFor.name}」的效期 ${formatDate(expiry)}` });
    setExpiryFor(null);
  };
  const quickPress = (k: QuickActionKey) => {
    if (k === 'use') return setQuickSheet('use');
    if (k === 'entry') return setQuickSheet('entry');
    const href = { shopping: '/shopping?action=add', scan: '/scan', stockIn: '/purchase-add', todo: '/plans/todos', logService: '/vehicle?action=logService' }[k];
    router.push(href as never);
  };
  const toneColor = (tone: (typeof QUICK)[QuickActionKey]['tone']) => (tone === 'neutral' ? { tint: t.c.surfaceSubtle, color: t.c.ink2 } : { tint: t.c[`${tone}Tint`], color: tone === 'vehicle' ? t.c.vehicle : t.c[`${tone}Strong`] });
  const seen = new Set<string>();
  const nothing = !masked.shown.length && !masked.locked.length;

  return (
    <Screen>
      <ModuleHeader title="今天" subtitle={dateLabel(today)} testID="module-switch" right={<View style={{ flexDirection: 'row' }}><MessageButton /><NotifyBell /></View>} />
      <View style={{ flexDirection: 'row', gap: t.space[2] }} testID="home-quick">
        {quickActions(usable).map((k) => {
          const q = QUICK[k];
          const c = toneColor(q.tone);
          return <QuickAction key={k} icon={q.icon} label={q.label} onPress={() => quickPress(k)} testID={q.testID} tint={c.tint} color={c.color} />;
        })}
      </View>
      <Pressable onPress={() => router.push('/tools' as never)} accessibilityRole="button" accessibilityLabel="小工具：晚餐轉盤、比價、分帳、計時器" testID="home-tools"
        style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], alignSelf: 'flex-start', paddingVertical: t.space[1] }}>
        <Icon name="tools" size={18} color={t.c.ink2} />
        <Text style={[t.type.label, { color: t.c.ink2 }]}>小工具：晚餐轉盤・比價・分帳・計時器</Text>
      </Pressable>
      {me && deviceRevoked ? <Notice testID="device-revoked-home" text="這台裝置已被移除，已停止同步。本機資料保留；要清除，請到「家庭」選「離開家庭」。" /> : null}
      {!me ? <Notice testID="removed-notice" text="你已被移出這個家庭，之後不會再收到新資料。可以到「家庭」選「離開家庭」清除這台裝置上的資料。" /> : null}
      {/* 模組的置頂警示（模組有開且沒上鎖；例：issue 165-B 強制險過期） */}
      {MODULE_UI.map((m) => (m.HomeAlert && usable(m.key) ? <m.HomeAlert key={m.key} /> : null))}
      {/* ＃109 主動提醒：最多 3 張；待處理不重複列出 */}
      {me ? <SuggestCardsView sg={sg} show={show} skip={skipSuggest} /> : null}
      {/* #80 用餐確認：家庭計劃有開且沒上鎖時，顯示人數與自己一鍵回覆 */}
      {mealCard ? <MealTodayCard /> : null}
      {/* 模組提供的首頁卡片（issue 248；例：電子寵物放在前面，開啟模組後容易找到） */}
      {MODULE_UI.map((m) => (m.HomeCard && on(m.key) ? <m.HomeCard key={m.key} today={today} /> : null))}
      {showTasks ? (
        <Card testID="onboarding-card">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>開始使用・{doneCount}/{taskTotal}</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => me && mutate(mutations.onboarding(sync, me.id, { hidden: true }))}>
              <Text style={[t.type.label, { color: t.c.muted }]}>隱藏</Text>
            </Pressable>
          </View>
          {TASKS.map((k) => {
            const isDone = done.has(k);
            return (
              <Pressable key={k} accessibilityRole="button" disabled={isDone} onPress={() => TASK_ROUTE[k] && router.push(TASK_ROUTE[k] as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }}>
                <Icon name={isDone ? 'done' : 'pending'} size={20} color={isDone ? t.accent : t.c.muted} />
                <Text style={[t.type.body, { color: isDone ? t.c.muted : t.c.ink, flex: 1, textDecorationLine: isDone ? 'line-through' : 'none' }]}>{ONBOARDING_TASK_LABEL[k]}</Text>
                {!isDone ? <Text style={[t.type.label, { color: t.accent }]}>前往</Text> : null}
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" disabled={aiDone} onPress={() => aiTask && router.push(aiTaskRoute(aiTask) as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }} testID="onboarding-ai">
            <Icon name={aiDone ? 'done' : 'pending'} size={20} color={aiDone ? t.accent : t.c.muted} />
            <Text style={[t.type.body, { color: aiDone ? t.c.muted : t.c.ink, flex: 1, textDecorationLine: aiDone ? 'line-through' : 'none' }]}>{aiTask ? aiTaskLabel(aiTask) : '設定 AI 助手'}</Text>
            {!aiDone ? <Text style={[t.type.label, { color: t.accent }]}>{aiTask?.kind === 'waiting' ? '查看' : '前往'}</Text> : null}
          </Pressable>
        </Card>
      ) : null}

      {nothing ? (
        on('inventory')
          ? <EmptyState icon="done" testID="home-empty" text="目前沒有需要處理的事。快用完、效期快到、要繳的帳單與今天的待辦會出現在這裡。" actionLabel="新增物品（例：衛生紙）" onAction={() => router.push('/items?add=1')} />
          : <EmptyState icon="done" testID="home-empty" text="目前沒有需要處理的事。要繳的帳單與今天的待辦會出現在這裡。" />
      ) : (
        <Card testID="today-pending">
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space[2] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>待處理・{masked.shown.length + masked.locked.reduce((n, g) => n + g.count, 0)}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>依急迫排序</Text>
          </View>
          {page.shown.map((p) => {
            const id = KIND_TESTID[p.kind] && !seen.has(p.kind) ? KIND_TESTID[p.kind] : undefined;
            seen.add(p.kind);
            return <PendingRow key={p.key} p={p} today={today} testID={id} onPress={() => (p.href ? router.push(p.href as never) : act(p))} onAction={p.action ? () => act(p) : undefined} actionTestID={actionTestID(p)} />;
          })}
          {masked.locked.map((g) => (
            <View key={g.module} testID={`today-locked-${g.module}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }}>
              <Icon name="key" size={18} color={t.c.ink2} />
              <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>{lockedPendingText(g.module as LockKey, g.count)}・已上鎖</Text>
              <Button label="解鎖" size="sm" variant="outline" onPress={() => setUnlock(g.module as LockKey)} testID={`today-unlock-${g.module}`} />
            </View>
          ))}
          {page.more || expanded ? (
            <Pressable accessibilityRole="button" onPress={() => setExpanded(!expanded)} testID="today-pending-all" style={{ minHeight: t.size.touch, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={[t.type.control, { color: t.accent }]}>{expanded ? '收起' : `全部（還有 ${page.more} 筆）`}</Text>
            </Pressable>
          ) : null}
        </Card>
      )}

      <TodaySummaryCards on={on} visible={(m) => visible(m as LockKey)} today={today} />

      <PayBillSheet due={paying} onClose={() => setPaying(null)} show={toast.show} aboveNav />
      <QuickUseSheet visible={quickSheet === 'use'} onClose={() => setQuickSheet(null)} aboveNav />
      <QuickEntrySheet visible={quickSheet === 'entry'} onClose={() => setQuickSheet(null)} aboveNav />
      <BatchExpirySheet visible={quickSheet === 'expiry'} onClose={() => setQuickSheet(null)} aboveNav />
      <BottomSheet visible={!!amountFor} onClose={() => setAmountFor(null)} title={`補金額・${amountFor?.note ?? ''}`} testID="amount-sheet" footer={<Button label="儲存金額" block testID="amount-save" onPress={() => {
        const n = Number(amount);
        if (!amountFor || !(n > 0)) return;
        const m = mutations.updateEntry(amountFor, { ...amountFor, amount: n }, amountFor.ownerUserId, sealPersonal);
        if (typeof m === 'string') return;
        mutate(m);
        show({ message: `已補上金額 ${formatNtd(n)}` });
        setAmountFor(null);
      }} />}>
        <FormField label="發票總金額" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="NT$" testID="amount-input" />
      </BottomSheet>
      <BottomSheet visible={!!expiryFor} onClose={() => setExpiryFor(null)} title={`補效期・${expiryFor?.name ?? ''}`} footer={<Button label="儲存效期" block onPress={saveExpiry} testID="expiry-save" />} testID="expiry-sheet">
        <DateField label="有效期限" value={expiry} onChange={(v) => { setExpiry(v); setExpiryError(undefined); }} error={expiryError} testID="expiry-input" />
      </BottomSheet>
      {unlock ? <ModuleUnlockSheet lockKey={unlock} onClose={() => setUnlock(null)} onUnlocked={() => setUnlock(null)} /> : null}
    </Screen>
  );
}

/** 動作按鈕的 testID（e2e 沿用舊版首頁的名稱） */
function actionTestID(p: TodayPending): string {
  const name = p.ref?.name ?? p.title;
  if (p.kind === 'low') return `low-add-${p.title.replace(/庫存不足$/, '')}`;
  if (p.kind === 'restock') return `restock-add-${p.title.replace(/(用完了|快用完)$/, '')}`;
  if (p.kind === 'bill') return `home-bill-pay-${p.title}`;
  if (p.kind === 'expiryMissing' && p.members) return 'home-expiry-batch';
  return `pending-action-${p.kind}-${name}`;
}

function badgeOf(p: TodayPending, today: string): { label: string; tone: BadgeTone } | null {
  if (p.kind === 'suspension') return { label: '公告', tone: 'danger' };
  if (p.kind === 'stockIssue') return { label: '待盤點', tone: 'danger' };
  if (!p.due) return null;
  if (p.due < today) return { label: '逾期', tone: 'danger' };
  if (p.due === today) return { label: '今天', tone: 'danger' };
  return null;
}

function PendingRow({ p, today, onPress, onAction, actionTestID, testID }: { p: TodayPending; today: string; onPress: () => void; onAction?: () => void; actionTestID: string; testID?: string }) {
  const t = useTheme();
  const badge = badgeOf(p, today);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={testID} style={{ minHeight: t.size.row, paddingVertical: t.space[2], flexDirection: 'row', alignItems: 'center', gap: t.space[3], borderTopWidth: 1, borderTopColor: t.c.divider }}>
      <Icon name={KIND_ICON[p.kind]} size={20} color={badge?.tone === 'danger' ? t.c.danger : t.c.ink2} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{p.title}</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={2}>{p.detail}</Text>
      </View>
      {badge ? <Badge label={badge.label} tone={badge.tone} /> : null}
      {p.action && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${p.action}：${p.title}`} onPress={onAction} hitSlop={8} testID={actionTestID} style={{ minHeight: t.size.touch, justifyContent: 'center', paddingHorizontal: t.space[3], borderRadius: t.radius.pill, borderWidth: 1, borderColor: t.accent }}>
          <Text style={[t.type.control, { color: t.accent }]}>{p.action}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function QuickAction({ icon, label, onPress, testID, tint, color }: { icon: IconName; label: string; onPress: () => void; testID: string; tint?: string; color?: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID}
      style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: t.space[3], borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surface }}>
      <View style={{ width: 36, height: 36, borderRadius: t.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: tint ?? t.accentTint }}>
        <Icon name={icon} size={20} color={color ?? t.c.inventoryStrong} />
      </View>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>{label}</Text>
    </Pressable>
  );
}
