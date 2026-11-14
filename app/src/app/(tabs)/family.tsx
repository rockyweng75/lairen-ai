import { MODULE_REGISTRY, checkAdminRetention, type Role } from '@home/shared';
import { useMemo, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Button, ConfirmDialog, FormField, Notice, Screen, Section, SwipeGroup, SwipeHint, SwipeRow, SyncStatus, BottomSheet, useToast } from '../../components';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { liveRows } from '../../data/sync';
import { useTheme } from '../../theme';

interface MemberRow { id: string; displayName: string; role: Role }
interface ModuleRow { id: string; key: string; isEnabled: boolean }

/** 家庭：成員、模組開關、家庭名稱、離開家庭。邀請家人（QR Code）在設定同步方式後開放。 */
export default function Family() {
  const t = useTheme();
  const toast = useToast();
  const { me, household, sync, mutate, leaveHousehold } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const isAdmin = household?.role === 'Admin';

  const members = useMemo(
    () => liveRows<MemberRow>(sync, 'member').sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === 'Admin' ? -1 : 1)),
    [sync],
  );
  const modules = useMemo(() => new Map(liveRows<ModuleRow>(sync, 'module').map((m) => [m.key, m])), [sync]);
  const asMembers = members.map((m) => ({ userId: m.id, role: m.role }));

  const changeRole = (m: MemberRow) => {
    const role: Role = m.role === 'Admin' ? 'Member' : 'Admin';
    const reason = checkAdminRetention(asMembers, { kind: 'changeRole', userId: m.id, role });
    if (reason) return setError(reason);
    mutate(mutations.updateMember(m.id, { role }));
    toast.show({ aboveNav: true, message: `已將 ${m.displayName} 設為${role === 'Admin' ? '管理者' : '成員'}` });
  };
  const remove = (m: MemberRow) => {
    const reason = checkAdminRetention(asMembers, { kind: 'remove', userId: m.id });
    if (reason) return setError(reason);
    mutate(mutations.removeMember(m.id));
    toast.show({ aboveNav: true, message: `已移除 ${m.displayName}`, onUndo: async () => mutate(mutations.restoreMember(m.id)) });
  };
  const leaveReason = me ? checkAdminRetention(asMembers, { kind: 'leave', userId: me.id }) : null;

  return (
    <Screen title={household?.name ?? ''} subtitle={`${me?.displayName ?? ''}・${isAdmin ? '管理者' : '成員'}`} headerRight={<View style={{ paddingTop: t.space[2] }}><SyncStatus /></View>}>
      {error ? <Notice text={error} /> : null}

      <Section title={`家庭成員・${members.length} 人`}>
        {isAdmin && members.length > 1 ? <SwipeHint text="← 向左滑可變更角色或移除" /> : null}
        <SwipeGroup>
          {members.map((m) => {
            const mine = m.id === me?.id;
            const body = (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <View style={{ width: 36, height: 36, borderRadius: t.radius.pill, backgroundColor: t.accentTint, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={[t.type.bodyStrong, { color: t.accent }]}>{m.displayName.slice(0, 1)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{m.displayName}{mine ? '（你）' : ''}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{m.role === 'Admin' ? '管理者' : '成員'}</Text>
                </View>
              </View>
            );
            if (!isAdmin || mine) {
              return (
                <View key={m.id} testID={`member-${m.displayName}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>
                  {body}
                </View>
              );
            }
            return (
              <SwipeRow key={m.id} id={m.id} testID={`member-${m.displayName}`} actions={[{ label: m.role === 'Admin' ? '設為成員' : '設為管理者', icon: '★', onPress: () => changeRole(m) }, { label: '移除', icon: '✕', onPress: () => remove(m) }]}>
                {body}
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        <Notice tone="info" text="邀請家人：設定同步方式（雲端硬碟、家裡的電腦或同一個 Wi-Fi）後，可以在這裡出示 QR Code 讓家人掃描加入。" />
      </Section>

      <Section title="模組">
        {MODULE_REGISTRY.filter((d) => !d.comingSoon).map((d) => {
          const on = d.required || !!modules.get(d.key)?.isEnabled;
          return (
            <View key={d.key} style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>{d.name}</Text>
                {d.required ? <Text style={[t.type.caption, { color: t.c.muted }]}>核心模組，不能停用</Text> : null}
              </View>
              <Switch
                value={on}
                disabled={d.required || !isAdmin}
                onValueChange={(v) => { mutate(mutations.toggleModule(d.key, v)); toast.show({ aboveNav: true, message: `已${v ? '啟用' : '停用'}${d.name}${v ? '' : '（資料保留）'}` }); }}
                trackColor={{ true: t.accent, false: t.c.fieldBorder }}
                accessibilityLabel={d.name}
              />
            </View>
          );
        })}
      </Section>

      <View style={{ gap: t.space[2] }}>
        {isAdmin ? <Button label="修改家庭名稱" variant="outline" size="sm" onPress={() => setRenaming(household?.name ?? '')} style={{ alignSelf: 'flex-start' }} /> : null}
        <Button label="離開家庭" variant="danger-outline" size="sm" onPress={() => setConfirmLeave(true)} style={{ alignSelf: 'flex-start' }} testID="leave" />
      </View>

      <BottomSheet visible={renaming !== null} onClose={() => setRenaming(null)} title="修改家庭名稱" footer={<Button label="儲存" block onPress={() => {
        if (!renaming?.trim() || !household) return;
        mutate(mutations.renameHousehold(household.id, renaming));
        toast.show({ aboveNav: true, message: `已改名為「${renaming.trim()}」` });
        setRenaming(null);
      }} />}>
        <FormField label="家庭名稱" value={renaming ?? ''} onChangeText={setRenaming} maxLength={30} />
      </BottomSheet>

      <ConfirmDialog
        visible={confirmLeave}
        blocked={!!leaveReason && members.length > 1}
        title="離開這個家？"
        message={leaveReason && members.length > 1 ? leaveReason : '這台裝置上的家庭資料會被清除。尚未設定同步時，資料無法復原。'}
        confirmLabel="離開並清除資料"
        onConfirm={async () => { setConfirmLeave(false); await leaveHousehold(); }}
        onCancel={() => setConfirmLeave(false)}
      />
    </Screen>
  );
}
