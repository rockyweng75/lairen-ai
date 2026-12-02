import { ONBOARDING_TASK_KEYS, ONBOARDING_TASK_LABEL, formatNtd, formatQuantity, DOCUMENT_LABEL, loanCandidates, usageText, type DocumentType } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { NotifyBell } from '../../features/NotifyBell';
import { Badge, BottomSheet, Button, Card, DateField, EmptyState, FormField, isIsoDate, ModuleHeader, Notice, Screen, Section, useToast } from '../../components';
import { formatDate } from '../../components/DateField';
import { homeSummary } from '../../data/inventory';
import { entryViews, pendingAmounts, shoppingViews, type EntryView } from '../../data/ledger';
import { mutations } from '../../data/mutations';
import { getRow, liveRows } from '../../data/sync';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { isModuleOn } from '../../data/modules';
import { useModuleVisible } from '../../features/ModuleLock';
import { lockedPendingText } from '../../data/moduleLock';
import { nextTrip } from '../../data/plans';
import { Icon } from '../../components/Icon';
import { ItemIcon } from '../../components/ItemIcon';
import { restockViews } from '../../data/usage';
import { useToday } from '../../data/today';
import { QuickEntrySheet } from '../../features/QuickEntrySheet';
import { QuickUseSheet } from '../../features/QuickUseSheet';
import { BatchExpirySheet } from '../../features/BatchExpirySheet';
import { useQuickRecord } from '../../features/useQuickRecord';
import type { IconName } from '../../components/Icon';
import { loanSources } from '../../data/circles';
import { rulesOf } from '../../data/notifications';
import { useCircles } from '../../features/circles/useCircles';
import { SuggestCards } from '../../features/SuggestCards';
import { BILL_TONE, dueBadge, PayBillSheet, useBills } from '../../features/BillSheets';
import { billDueText, type BillDue } from '@home/shared';
import { MealTodayCard } from '../../features/MealTodayCard';

const TASK_ROUTE: Partial<Record<string, string>> = { spaces: '/locations', itemQty: '/quantities', invite: '/household' };
const TASKS = ONBOARDING_TASK_KEYS.filter((k) => k !== 'carrier');

/** 居家倉管首頁：只顯示倉管資料（不跨模組）；待補資料可就地補完 */
export default function Home() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate, me, openPersonal, sealPersonal, deviceRevoked } = useSession();
  const today = useToday();
  // #94：家計簿、家庭計劃上鎖且還沒解鎖時，首頁不列它們的內容（只寫「家計簿有 2 筆待處理」）
  const visible = useModuleVisible();
  const pendingEntries = useMemo(() => pendingAmounts(entryViews(sync, me?.id ?? null, openPersonal)), [sync, me, openPersonal]);
  const shopping = useMemo(() => shoppingViews(sync, () => ''), [sync]);
  const shoppingCount = shopping.length;
  // 快用完 → 加到下一次預約採購（家庭計劃停用時只加入採購清單）
  const trip = useMemo(() => (isModuleOn(sync, 'plans') && visible('plans') ? nextTrip(sync) : null), [sync, visible]);
  const addRestock = (item: { id: string; name: string; baseUnit: string }) => {
    const lastIn = liveRows<{ itemId: string; type: string; inputQuantity: number; inputUnit: string; createdAt: string }>(sync, 'transaction').filter((x) => x.itemId === item.id && x.type === 'In').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
    const m = mutations.addShopping({ itemId: item.id, name: item.name, quantity: lastIn?.inputQuantity ?? 1, unit: lastIn?.inputUnit ?? item.baseUnit });
    mutate(m);
    toast.show({ aboveNav: true, message: trip ? `已把「${item.name}」加到${formatDate(trip.due)}的「${trip.event.title}」` : `已把「${item.name}」加入採購清單`, onUndo: async () => mutate(mutations.deleteShopping(m.ids!.id)) });
  };
  // 快速動作（#62）：用掉／記帳／加採購／掃描；首頁就是 #63 之前的「今天頁」
  const quick = useQuickRecord({ aboveNav: true });
  const ledgerOn = isModuleOn(sync, 'ledger');
  const ledgerHidden = ledgerOn && !visible('ledger');
  const [quickSheet, setQuickSheet] = useState<'use' | 'entry' | 'expiry' | null>(null);
  const [amountFor, setAmountFor] = useState<EntryView | null>(null);
  const [amount, setAmount] = useState('');
  const summary = useMemo(() => homeSummary(sync), [sync]);
  // 用完再補登的推估：已用完或推估 7 天內用完（低於安全存量的另外列在「庫存不足」）
  const restock = useMemo(() => restockViews(sync, today, new Set(summary.low.map((i) => i.id))), [sync, summary, today]);
  // issue 112 親友圈：別家的借用申請（待處理）、借出／借入快到期或逾期（圈資料只在這台裝置）
  const { circles, cache } = useCircles();
  const loans = useMemo(() => loanCandidates(loanSources(sync, circles, cache), today, rulesOf(sync).Loan.leadDays ?? 1), [sync, circles, cache, today]);
  // #81 繳費：快到期與逾期（逾期持續顯示直到標記已繳或略過這期）；家計簿上鎖時只顯示筆數
  const billData = useBills(today);
  const bills = ledgerOn ? billData.urgent : [];
  const [paying, setPaying] = useState<BillDue | null>(null);
  const [expiryFor, setExpiryFor] = useState<{ batchId: string; name: string } | null>(null);
  const [expiry, setExpiry] = useState('');
  const [expiryError, setExpiryError] = useState<string>();

  // 開始使用清單：建立家庭、空間、數量依資料推得；邀請家人在多於一位成員時完成
  const task = me ? getRow<{ done: string[]; hidden: boolean }>(sync, 'onboarding', me.id) : undefined;
  const done = new Set(task?.done ?? []);
  done.add('household');
  if (liveRows(sync, 'location').length) done.add('spaces');
  if (liveRows(sync, 'member').length > 1) done.add('invite');
  const openTasks = task?.hidden ? [] : TASKS;
  const doneCount = openTasks.filter((k) => done.has(k)).length;
  const showTasks = !task?.hidden && doneCount < openTasks.length;

  const saveExpiry = () => {
    if (!expiryFor) return;
    if (!isIsoDate(expiry)) return setExpiryError('請輸入正確的日期，例如 2027-06-01');
    mutate(mutations.updateBatch(expiryFor.batchId, { expiryDate: expiry }));
    toast.show({ aboveNav: true, message: `已補上「${expiryFor.name}」的效期 ${formatDate(expiry)}` });
    setExpiryFor(null);
  };

  const nothing = !bills.length && !loans.length && !pendingEntries.length && !restock.length && !summary.stockIssues.length && !summary.low.length && !summary.expiryMissing.length && !summary.expiringSoon.length && !summary.maintenanceDue.length && !summary.missingDocs.length;

  return (
    <Screen>
      <ModuleHeader title="居家倉管" testID="module-switch" right={<NotifyBell />} />
      <View style={{ flexDirection: 'row', gap: t.space[2] }} testID="home-quick">
        <QuickAction icon="minus" label="用掉" onPress={() => setQuickSheet('use')} testID="home-quick-use" />
        {ledgerOn && !ledgerHidden ? <QuickAction icon="wallet" label="記帳" onPress={() => setQuickSheet('entry')} testID="home-quick-entry" tint={t.c.ledgerTint} color={t.c.ledgerStrong} /> : null}
        <QuickAction icon="shopping" label="加採購" onPress={() => router.push('/shopping?action=add')} testID="home-quick-shopping" />
        <QuickAction icon="scan" label="掃描" onPress={() => router.push('/scan')} testID="home-scan" tint={t.c.surfaceSubtle} color={t.c.ink2} />
      </View>
      {shoppingCount ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/shopping')} testID="home-shopping" style={{ backgroundColor: t.accentTint, borderRadius: t.radius.lg, padding: t.space[4], flexDirection: 'row', alignItems: 'center' }}>
          <Icon name="shopping" size={20} color={t.c.inventoryStrong} />
          <Text style={[t.type.bodyStrong, { color: t.c.inventoryStrong, flex: 1, marginLeft: t.space[2] }]}>採購清單・{shoppingCount} 項待買</Text>
          <Text style={[t.type.control, { color: t.accent }]}>查看</Text>
        </Pressable>
      ) : null}
      {/* ＃109 主動提醒：最多 3 張，依急迫度；一鍵處理、稍後、不要再提醒這類 */}
      {me ? <SuggestCards show={(o) => toast.show({ aboveNav: true, ...o })} /> : null}
      {/* #80 用餐確認：家庭計劃有開且沒上鎖時，今天頁顯示人數與自己一鍵回覆 */}
      {me && isModuleOn(sync, 'plans') && visible('plans') ? <MealTodayCard /> : null}
      {me && deviceRevoked ? <Notice testID="device-revoked-home" text="這台裝置已被移除，已停止同步。本機資料保留；要清除，請到「家庭」選「離開家庭」。" /> : null}
      {!me ? <Notice testID="removed-notice" text="你已被移出這個家庭，之後不會再收到新資料。可以到「家庭」選「離開家庭」清除這台裝置上的資料。" /> : null}
      {showTasks ? (
        <Card testID="onboarding-card">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>開始使用・{doneCount}/{openTasks.length}</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => me && mutate(mutations.onboarding(sync, me.id, { hidden: true }))}>
              <Text style={[t.type.label, { color: t.c.muted }]}>隱藏</Text>
            </Pressable>
          </View>
          {openTasks.map((k) => {
            const isDone = done.has(k);
            return (
              <Pressable key={k} accessibilityRole="button" disabled={isDone} onPress={() => TASK_ROUTE[k] && router.push(TASK_ROUTE[k] as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }}>
                <Icon name={isDone ? 'done' : 'pending'} size={20} color={isDone ? t.accent : t.c.muted} />
                <Text style={[t.type.body, { color: isDone ? t.c.muted : t.c.ink, flex: 1, textDecorationLine: isDone ? 'line-through' : 'none' }]}>{ONBOARDING_TASK_LABEL[k]}</Text>
                {!isDone ? <Text style={[t.type.label, { color: t.accent }]}>前往</Text> : null}
              </Pressable>
            );
          })}
        </Card>
      ) : null}

      {nothing ? (
        <EmptyState icon="done" testID="home-empty" text="目前沒有需要處理的事。低於安全存量、效期快到或待補資料的物品會出現在這裡。" actionLabel="新增物品（例：衛生紙）" onAction={() => router.push('/items?add=1')} />
      ) : null}

      {bills.length && ledgerHidden ? (
        <Card testID="home-bills-locked"><Text style={[t.type.body, { color: t.c.ink2 }]}>家計簿有 {bills.length} 筆待繳費用・已上鎖</Text></Card>
      ) : bills.length ? (
        <Section icon="tax" title={`待繳費用・${bills.length}`} testID="home-bills" right={<Pressable accessibilityRole="button" onPress={() => router.push('/ledger/bills')} hitSlop={8}><Text style={[t.type.control, { color: t.accent }]}>全部</Text></Pressable>}>
          {bills.map((d) => (
            <Row key={`${d.bill.id}:${d.period}`} title={d.bill.name} detail={`${billDueText(d)}・${d.amount != null ? formatNtd(d.amount) : '金額待輸入'}${d.bill.ownerUserId ? '・個人' : ''}`} badge={<Badge label={dueBadge(d)} tone={BILL_TONE[d.status]} />}
              action="已繳" onAction={() => setPaying(d)} actionTestID={`home-bill-pay-${d.bill.name}`} onPress={() => router.push(`/ledger/bills?pay=${d.bill.id}:${d.period}` as never)} />
          ))}
        </Section>
      ) : null}

      {loans.length ? (
        <Section icon="family" title={`親友借用・${loans.length}`} testID="home-loans">
          {loans.map((n) => (
            <Row key={n.key} title={n.title} detail={n.body} badge={n.key.startsWith('loan:req:') ? <Badge label="申請" tone="pending" /> : /逾期/.test(n.title) ? <Badge label="逾期" tone="danger" /> : <Badge label="快到期" tone="warning" />}
              action={n.actionLabel ?? undefined} onPress={() => router.push((n.url ?? '/circles') as never)} />
          ))}
        </Section>
      ) : null}

      {pendingEntries.length && ledgerHidden ? (
        <Card testID="home-pending-locked"><Text style={[t.type.body, { color: t.c.ink2 }]}>{lockedPendingText('ledger', pendingEntries.length)}・已上鎖</Text></Card>
      ) : pendingEntries.length ? (
        <Section icon="receipt" title={`金額待補・${pendingEntries.length}`} testID="home-pending-amount" right={<Pressable accessibilityRole="button" onPress={() => router.push('/purchase?filter=pending')} hitSlop={8} testID="home-pending-purchases"><Text style={[t.type.control, { color: t.accent }]}>採購紀錄</Text></Pressable>}>
          {pendingEntries.map((e) => (
            <Row key={e.id} title={e.note || '採購'} detail={`${e.date.slice(5).replace('-', '/')}・${e.ownerUserId ? '個人' : '共用'}・不計入家計簿合計`} action="補金額" onPress={() => { setAmount(''); setAmountFor(e); }} />
          ))}
        </Section>
      ) : null}

      {summary.stockIssues.length ? (
        <Section icon="warning" title="庫存差異" testID="home-stock-issues">
          <Text style={[t.type.caption, { color: t.c.muted }]}>家人在不同裝置同時用掉，合併後數量變成負的。請確認實際數量。</Text>
          {summary.stockIssues.map(({ item, batchId, shortage }) => (
            <Row key={batchId} item={item} title={item.name} detail={`多扣了 ${shortage} ${item.baseUnit}`} badge={<Badge label="待盤點" tone="danger" />} action="補回" onPress={() => {
              mutate(mutations.fixShortage(batchId, item, shortage));
              toast.show({ aboveNav: true, message: `已補回「${item.name}」${shortage} ${item.baseUnit}` });
            }} />
          ))}
        </Section>
      ) : null}

      {restock.length ? (
        <Section icon="shopping" title={`該補貨了・${restock.length}`} testID="home-restock">
          {restock.map(({ item, usage }) => (
            <Row key={item.id} item={item} title={item.name} detail={usageText(usage, item.baseUnit)} badge={<Badge label={usage.state === 'out' ? '用完了' : `推估 ${usage.days} 天`} tone={usage.state === 'out' ? 'danger' : 'warning'} />} onPress={() => router.push(`/item/${item.id}`)}
              action={shopping.some((r) => r.itemId === item.id) ? undefined : trip ? '加到下次採購' : '加入清單'} onAction={() => addRestock(item)} actionTestID={`restock-add-${item.name}`} />
          ))}
        </Section>
      ) : null}

      {summary.low.length ? (
        <Section icon="lowStock" title={`庫存不足・${summary.low.length}`} testID="home-low">
          {summary.low.map((i) => (
            <Row key={i.id} item={i} title={i.name} detail={`剩 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}・安全存量 ${i.safetyStock}`} badge={<Badge label="低庫存" tone="warning" />} onPress={() => router.push(`/item/${i.id}`)}
              action={shopping.some((r) => r.itemId === i.id) ? undefined : '加採購'} onAction={() => quick.addShopping(i)} actionTestID={`low-add-${i.name}`} />
          ))}
        </Section>
      ) : null}

      {summary.expiryMissing.length ? (
        <Section icon="expiry" title={`效期待補・${summary.expiryMissing.length}`} testID="home-expiry-missing" right={summary.expiryMissing.length > 1 ? <Pressable accessibilityRole="button" onPress={() => setQuickSheet('expiry')} hitSlop={8} testID="home-expiry-batch"><Text style={[t.type.control, { color: t.accent }]}>一次補</Text></Pressable> : undefined}>
          {summary.expiryMissing.map(({ batch, item }) => (
            <Row
              key={batch.id}
              item={item}
              title={item.name}
              detail={`${formatQuantity(batch.remaining, item.baseUnit, item.conversions)}・入庫 ${batch.createdAt.slice(5, 10).replace('-', '/')}`}
              action="補效期"
              onPress={() => {
                setExpiry('');
                setExpiryError(undefined);
                setExpiryFor({ batchId: batch.id, name: item.name });
              }}
            />
          ))}
        </Section>
      ) : null}

      {summary.expiringSoon.length ? (
        <Section icon="expiry" title="即將到期（14 天內）" testID="home-expiring" right={<Pressable accessibilityRole="button" onPress={() => router.push('/due')} hitSlop={8} testID="home-due-all"><Text style={[t.type.control, { color: t.accent }]}>全部</Text></Pressable>}>
          {summary.expiringSoon.map(({ batch, item, days }) => (
            <Row key={batch.id} item={item} title={item.name} detail={`${formatQuantity(batch.remaining, item.baseUnit, item.conversions)}・${formatDate(batch.expiryDate!)}`} badge={<Badge label={days < 0 ? `過期 ${-days} 天` : days === 0 ? '今天到期' : `${days} 天後`} tone={days <= 0 ? 'danger' : 'warning'} />} onPress={() => router.push(`/item/${item.id}`)} />
          ))}
        </Section>
      ) : null}

      {summary.maintenanceDue.length ? (
        <Section icon="service" title="保養提醒" right={<Pressable accessibilityRole="button" onPress={() => router.push('/due')} hitSlop={8} testID="home-due-mnt"><Text style={[t.type.control, { color: t.accent }]}>全部</Text></Pressable>}>
          {summary.maintenanceDue.map((i) => (
            <Row key={i.id} item={i} title={i.name} detail={`下次保養 ${formatDate(i.nextDueAt!)}`} badge={<Badge label="保養" tone="info" />} onPress={() => router.push(`/asset/${i.id}`)} />
          ))}
        </Section>
      ) : null}

      {summary.missingDocs.length ? (
        <Section icon="document" title="保固憑證待補">
          {summary.missingDocs.map((i) => (
            <Row key={i.id} item={i} title={i.name} detail={`缺 ${i.missingDocs.map((d) => DOCUMENT_LABEL[d as DocumentType]).join('、')}`} badge={<Badge label={`缺 ${i.missingDocs.length} 項`} tone="pending" />} onPress={() => router.push(`/asset/${i.id}`)} />
          ))}
        </Section>
      ) : null}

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
        toast.show({ aboveNav: true, message: `已補上金額 ${formatNtd(n)}` });
        setAmountFor(null);
      }} />}>
        <FormField label="發票總金額" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="NT$" testID="amount-input" />
      </BottomSheet>

      <BottomSheet visible={!!expiryFor} onClose={() => setExpiryFor(null)} title={`補效期・${expiryFor?.name ?? ''}`} footer={<Button label="儲存效期" block onPress={saveExpiry} testID="expiry-save" />} testID="expiry-sheet">
        <DateField label="有效期限" value={expiry} onChange={(v) => { setExpiry(v); setExpiryError(undefined); }} error={expiryError} testID="expiry-input" />
      </BottomSheet>
    </Screen>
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

function Row({ title, detail, badge, action, onPress, onAction, actionTestID, item }: { title: string; detail: string; badge?: React.ReactNode; action?: string; onPress?: () => void; onAction?: () => void; actionTestID?: string; item?: Parameters<typeof ItemIcon>[0]['item'] }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      {item ? <ItemIcon item={item} size={32} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]}>{detail}</Text>
      </View>
      {badge}
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8} testID={actionTestID} style={{ minHeight: t.size.touch, justifyContent: 'center' }}>
          <Text style={[t.type.control, { color: t.accent }]}>{action}</Text>
        </Pressable>
      ) : action ? <Text style={[t.type.control, { color: t.accent }]}>{action}</Text> : null}
    </Pressable>
  );
}
