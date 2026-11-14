import { ONBOARDING_TASK_KEYS, ONBOARDING_TASK_LABEL, type OnboardingTasksDto, formatQuantity, DOCUMENT_LABEL, type DocumentType } from '@home/shared';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, BottomSheet, Button, Card, DateField, EmptyState, isIsoDate, Screen, Section, SyncStatus, useToast } from '../../components';
import { formatDate } from '../../components/DateField';
import { api } from '../../data/api';
import { homeSummary, mutations } from '../../data/inventory';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

const TASK_ROUTE: Partial<Record<string, string>> = { spaces: '/locations', itemQty: '/quantities', invite: '/family' };

/** 居家倉管首頁：只顯示倉管資料（不跨模組）；待補資料可就地補完 */
export default function Home() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { household, sync, mutate } = useSession();
  const summary = useMemo(() => homeSummary(sync), [sync]);
  const [tasks, setTasks] = useState<OnboardingTasksDto | null>(null);
  const [expiryFor, setExpiryFor] = useState<{ batchId: string; name: string } | null>(null);
  const [expiry, setExpiry] = useState('');
  const [expiryError, setExpiryError] = useState<string>();

  const loadTasks = useCallback(() => api<OnboardingTasksDto>('GET', '/onboarding/tasks').then(setTasks).catch(() => {}), []);
  useEffect(() => {
    loadTasks();
  }, [loadTasks, sync.cursor]);

  const openTasks = tasks && !tasks.hidden ? ONBOARDING_TASK_KEYS.filter((k) => k !== 'carrier') : [];
  const doneCount = openTasks.filter((k) => tasks?.done.includes(k)).length;
  const showTasks = tasks && !tasks.hidden && doneCount < openTasks.length;

  const saveExpiry = () => {
    if (!expiryFor) return;
    if (!isIsoDate(expiry)) return setExpiryError('請輸入正確的日期，例如 2027-06-01');
    mutate(mutations.updateBatch(expiryFor.batchId, { expiryDate: expiry }));
    toast.show({ aboveNav: true, message: `已補上「${expiryFor.name}」的效期 ${formatDate(expiry)}` });
    setExpiryFor(null);
  };

  const nothing = !summary.low.length && !summary.expiryMissing.length && !summary.expiringSoon.length && !summary.maintenanceDue.length && !summary.missingDocs.length;

  return (
    <Screen title={household?.name ?? ''} subtitle="居家倉管" headerRight={<View style={{ paddingTop: t.space[2] }}><SyncStatus /></View>}>
      {showTasks ? (
        <Card testID="onboarding-card">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>開始使用・{doneCount}/{openTasks.length}</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => api<OnboardingTasksDto>('PATCH', '/onboarding/tasks', { hidden: true }).then(setTasks).catch(() => {})}>
              <Text style={[t.type.label, { color: t.c.muted }]}>隱藏</Text>
            </Pressable>
          </View>
          {openTasks.map((k) => {
            const done = tasks!.done.includes(k);
            return (
              <Pressable key={k} accessibilityRole="button" disabled={done} onPress={() => TASK_ROUTE[k] && router.push(TASK_ROUTE[k] as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }}>
                <Text style={[t.type.bodyStrong, { color: done ? t.accent : t.c.muted, width: 20 }]}>{done ? '✓' : '○'}</Text>
                <Text style={[t.type.body, { color: done ? t.c.muted : t.c.ink, flex: 1, textDecorationLine: done ? 'line-through' : 'none' }]}>{ONBOARDING_TASK_LABEL[k]}</Text>
                {!done ? <Text style={[t.type.label, { color: t.accent }]}>前往</Text> : null}
              </Pressable>
            );
          })}
        </Card>
      ) : null}

      {nothing ? (
        <EmptyState testID="home-empty" text="目前沒有需要處理的事。低於安全存量、效期快到或待補資料的物品會出現在這裡。" actionLabel="＋ 新增物品（例：衛生紙）" onAction={() => router.push('/items?add=1')} />
      ) : null}

      {summary.low.length ? (
        <Section title={`庫存不足・${summary.low.length}`} testID="home-low">
          {summary.low.map((i) => (
            <Row key={i.id} title={i.name} detail={`剩 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}・安全存量 ${i.safetyStock}`} badge={<Badge label="低庫存" tone="warning" />} onPress={() => router.push(`/item/${i.id}`)} />
          ))}
        </Section>
      ) : null}

      {summary.expiryMissing.length ? (
        <Section title={`效期待補・${summary.expiryMissing.length}`} testID="home-expiry-missing">
          {summary.expiryMissing.map(({ batch, item }) => (
            <Row
              key={batch.id}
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
        <Section title="即將到期（14 天內）" testID="home-expiring">
          {summary.expiringSoon.map(({ batch, item, days }) => (
            <Row key={batch.id} title={item.name} detail={`${formatQuantity(batch.remaining, item.baseUnit, item.conversions)}・${formatDate(batch.expiryDate!)}`} badge={<Badge label={days < 0 ? `過期 ${-days} 天` : days === 0 ? '今天到期' : `${days} 天後`} tone={days <= 0 ? 'danger' : 'warning'} />} onPress={() => router.push(`/item/${item.id}`)} />
          ))}
        </Section>
      ) : null}

      {summary.maintenanceDue.length ? (
        <Section title="保養提醒">
          {summary.maintenanceDue.map((i) => (
            <Row key={i.id} title={i.name} detail={`下次保養 ${formatDate(i.nextDueAt!)}`} badge={<Badge label="保養" tone="info" />} onPress={() => router.push(`/asset/${i.id}`)} />
          ))}
        </Section>
      ) : null}

      {summary.missingDocs.length ? (
        <Section title="保固憑證待補">
          {summary.missingDocs.map((i) => (
            <Row key={i.id} title={i.name} detail={`缺 ${i.missingDocs.map((d) => DOCUMENT_LABEL[d as DocumentType]).join('、')}`} badge={<Badge label={`缺 ${i.missingDocs.length} 項`} tone="pending" />} onPress={() => router.push(`/asset/${i.id}`)} />
          ))}
        </Section>
      ) : null}

      <BottomSheet visible={!!expiryFor} onClose={() => setExpiryFor(null)} title={`補效期・${expiryFor?.name ?? ''}`} footer={<Button label="儲存效期" block onPress={saveExpiry} testID="expiry-save" />} testID="expiry-sheet">
        <DateField label="有效期限" value={expiry} onChange={(v) => { setExpiry(v); setExpiryError(undefined); }} error={expiryError} testID="expiry-input" />
      </BottomSheet>
    </Screen>
  );
}

function Row({ title, detail, badge, action, onPress }: { title: string; detail: string; badge?: React.ReactNode; action?: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]}>{detail}</Text>
      </View>
      {badge}
      {action ? <Text style={[t.type.control, { color: t.accent }]}>{action}</Text> : null}
    </Pressable>
  );
}
