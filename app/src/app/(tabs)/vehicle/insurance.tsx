import { CLAIM_STATUS_LABEL, formatNtd, POLICY_KIND_LABEL, policyStatus } from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, Button, Card, Chip, EmptyState, Fab, ModuleHeader, Section, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { Icon } from '../../../components/Icon';
import { useSelectedVehicle } from '../../../features/VehicleContext';
import { ClaimSheet, PolicySheet } from '../../../features/VehicleCareSheets';
import { mutations, type Mutation } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { claimsOf, currentPoliciesOf, policiesOf, type ClaimRow, type PolicyRow } from '../../../data/vehicle';
import { useTheme } from '../../../theme';
import { useToday } from '../../../data/today';

/** 保險：目前有效的保單（到期狀態、續保）、理賠紀錄、歷年保單 */
export default function VehicleInsurance() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const today = useToday();
  const { list, current: v, select } = useSelectedVehicle();
  const [sheet, setSheet] = useState<{ editing: PolicyRow | null; renewFrom: PolicyRow | null } | null>(null);
  const [claim, setClaim] = useState<{ policyId: string; editing: ClaimRow | null } | null>(null);
  // issue 165-B 首頁強制險過期卡、通知「續保」：?vehicle=…&renew=… 直接開續保表單
  const router = useRouter();
  const params = useLocalSearchParams<{ vehicle?: string; renew?: string }>();
  useEffect(() => {
    if (!params.renew) return;
    if (params.vehicle) select(params.vehicle);
    const p = policiesOf(sync, params.vehicle ?? v?.id ?? '').find((x) => x.id === params.renew);
    if (p) setSheet({ editing: null, renewFrom: p });
    router.setParams({ vehicle: undefined, renew: undefined });
  }, [params.renew]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useMemo(() => (v ? policiesOf(sync, v.id) : []), [sync, v]);
  const current = useMemo(() => (v ? currentPoliciesOf(sync, v.id) : []), [sync, v]);
  const history = all.filter((p) => !current.some((c) => c.id === p.id));
  const done = (message: string, undo?: Mutation) => toast.show({ message, onUndo: undo ? async () => mutate(undo) : undefined });
  const remove = (p: PolicyRow) => {
    const prev = all.filter((x) => x.renewedBy === p.id).map((x) => x.id);
    mutate(mutations.deletePolicy(sync, p));
    toast.show({ message: `已刪除${POLICY_KIND_LABEL[p.kind]}${p.premium ? '（保費紀錄一併刪除）' : ''}`, onUndo: async () => mutate(mutations.restorePolicy(sync, p, prev)) });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.vehicleBg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 120, gap: t.space[4] }}>
        <ModuleHeader title="保險" />
        {list.length > 1 ? (
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {list.map((x) => <Chip key={x.id} role="radio" label={x.name} selected={x.id === v?.id} onPress={() => select(x.id)} />)}
          </View>
        ) : null}
        {!v ? <EmptyState icon="car" text="先到總覽新增車輛。" /> : null}
        {v && !current.length ? <EmptyState icon="insurance" text="還沒有保單。新增強制險、任意險，到期前會提醒你續保。" testID="policy-empty" /> : null}
        {current.length ? <SwipeHint text="向左滑可編輯或刪除" /> : null}
        <SwipeGroup>
          {current.map((p) => {
            const st = policyStatus(p, today);
            const claims = claimsOf(sync, p.id);
            return (
              <SwipeRow key={p.id} id={p.id} testID={`policy-${POLICY_KIND_LABEL[p.kind]}`} onPress={() => setSheet({ editing: p, renewFrom: null })} actions={[{ label: '編輯', icon: 'edit', onPress: () => setSheet({ editing: p, renewFrom: null }) }, { label: '刪除', icon: 'delete', onPress: () => remove(p) }]}>
                <View style={{ gap: t.space[2] }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                    <Icon name="insurance" size={18} color={t.accent} />
                    <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{POLICY_KIND_LABEL[p.kind]}{p.insurer ? `・${p.insurer}` : ''}</Text>
                    {st.status === 'over' ? <Badge label="已過期" tone="danger" /> : st.status === 'soon' ? <Badge label="快到期" tone="warning" /> : <Badge label="有效" tone="ok" />}
                  </View>
                  <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`policy-period-${POLICY_KIND_LABEL[p.kind]}`}>
                    {formatDate(p.startDate)}–{formatDate(p.endDate)}・{st.daysLeft < 0 ? `已過 ${-st.daysLeft} 天` : `還有 ${st.daysLeft} 天`}
                  </Text>
                  {[p.policyNo ? `保單 ${p.policyNo}` : null, p.coverage || null, p.premium != null ? `保費 ${formatNtd(p.premium)}` : null].filter(Boolean).length ? (
                    <Text style={[t.type.caption, { color: t.c.muted }]}>{[p.policyNo ? `保單 ${p.policyNo}` : null, p.coverage || null, p.premium != null ? `保費 ${formatNtd(p.premium)}` : null].filter(Boolean).join('・')}</Text>
                  ) : null}
                  {p.agentName || p.agentPhone ? (
                    <Pressable accessibilityRole="link" disabled={!p.agentPhone} onPress={() => Linking.openURL(`tel:${p.agentPhone}`).catch(() => 0)} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
                      <Text style={[t.type.caption, { color: p.agentPhone ? t.accent : t.c.muted }]}>業務員 {p.agentName}{p.agentPhone ? `・${p.agentPhone}` : ''}</Text>
                    </Pressable>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
                    <Button label="續保" size="sm" variant={st.status === 'ok' ? 'outline' : 'primary'} onPress={() => setSheet({ editing: null, renewFrom: p })} testID={`policy-renew-${POLICY_KIND_LABEL[p.kind]}`} />
                    <Button label="新增理賠" size="sm" variant="secondary" onPress={() => setClaim({ policyId: p.id, editing: null })} testID={`claim-add-${POLICY_KIND_LABEL[p.kind]}`} />
                  </View>
                  {claims.map((c) => (
                    <Pressable key={c.id} accessibilityRole="button" onPress={() => setClaim({ policyId: p.id, editing: c })} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: 4 }}>
                      <Text style={[t.type.caption, { color: t.c.ink, flex: 1 }]}>{formatDate(c.date)}・{c.reason}{c.amount != null ? `・${formatNtd(c.amount)}` : ''}</Text>
                      <Badge label={CLAIM_STATUS_LABEL[c.status]} tone={c.status === 'Open' ? 'warning' : 'neutral'} />
                    </Pressable>
                  ))}
                </View>
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        {history.length ? (
          <Section title={`歷年保單・${history.length}`}>
            <Card style={{ gap: t.space[2] }}>
              {history.map((p) => (
                <Text key={p.id} style={[t.type.caption, { color: t.c.muted }]}>{POLICY_KIND_LABEL[p.kind]}{p.insurer ? `・${p.insurer}` : ''}・{formatDate(p.startDate)}–{formatDate(p.endDate)}{p.premium != null ? `・${formatNtd(p.premium)}` : ''}</Text>
              ))}
            </Card>
          </Section>
        ) : null}
      </ScrollView>
      {v ? <Fab label="新增保單" onPress={() => setSheet({ editing: null, renewFrom: null })} testID="policy-add" /> : null}
      <PolicySheet visible={!!sheet} vehicle={v} editing={sheet?.editing ?? null} renewFrom={sheet?.renewFrom ?? null} onClose={() => setSheet(null)} onDone={done} />
      <ClaimSheet visible={!!claim} policyId={claim?.policyId ?? null} editing={claim?.editing ?? null} onClose={() => setClaim(null)} onDone={done} />
    </SafeAreaView>
  );
}
