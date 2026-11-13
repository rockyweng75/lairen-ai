import type { InvitationDto, ModuleDto, Role } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, InviteCode, Notice, Screen, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../components';
import { api, ApiError } from '../data/api';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { useTheme } from '../theme';

interface MemberRow { id: string; userId: string; displayName: string; role: Role }
interface ModuleRow { id: string; key: string; isEnabled: boolean; sortOrder: number }

/**
 * M0 首頁：家庭名稱、成員（即時同步）、邀請家人、模組狀態。
 * 用來驗收「兩支手機登入同一家庭，新增資料 3 秒內互相看到」；倉管首頁內容在 M1 取代。
 */
export default function Home() {
  const t = useTheme();
  const toast = useToast();
  const { user, household, sync, live, logout, reloadHousehold } = useSession();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invite, setInvite] = useState<InvitationDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modules, setModules] = useState<ModuleDto[]>([]);
  const isAdmin = household?.role === 'Admin';

  const members = useMemo(
    () => liveRows<MemberRow>(sync, 'membership').sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === 'Admin' ? -1 : 1)),
    [sync],
  );
  const moduleRows = useMemo(() => liveRows<ModuleRow>(sync, 'module'), [sync]);

  // 角色可能被其他管理者改變：成員資料更新時重讀家庭
  const myRole = members.find((m) => m.userId === user?.id)?.role;
  useEffect(() => {
    if (myRole && household && myRole !== household.role) reloadHousehold().catch(() => {});
  }, [myRole, household, reloadHousehold]);

  useEffect(() => {
    api<ModuleDto[]>('GET', '/modules').then(setModules).catch(() => {});
  }, [moduleRows]);

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '發生錯誤，請稍後再試');
    }
  };

  const openInvite = () =>
    act(async () => {
      setInvite(await api<InvitationDto>('POST', '/invitations', { role: 'Member' }));
      setInviteOpen(true);
    });

  const remove = (m: MemberRow) =>
    act(async () => {
      await api('DELETE', `/members/${m.id}`);
      toast.show({ message: `已移除 ${m.displayName}`, onUndo: () => api('POST', `/members/${m.id}/restore`) });
    });

  const changeRole = (m: MemberRow) =>
    act(async () => {
      const role: Role = m.role === 'Admin' ? 'Member' : 'Admin';
      await api('PATCH', `/members/${m.id}`, { role });
      toast.show({ message: `已將 ${m.displayName} 設為${role === 'Admin' ? '管理者' : '成員'}` });
    });

  const leave = () =>
    act(async () => {
      await api('POST', '/members/leave');
      await reloadHousehold();
    });

  return (
    <Screen
      title={household?.name ?? ''}
      subtitle={`${user?.displayName ?? ''}・${isAdmin ? '管理者' : '成員'}`}
      headerRight={
        <View accessibilityLabel={live ? '即時同步中' : '離線'} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1], paddingTop: t.space[2] }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: live ? t.accent : t.c.muted }} />
          <Text style={[t.type.caption, { color: t.c.muted }]}>{live ? '即時同步' : '離線'}</Text>
        </View>
      }
      footer={<Button label="登出" variant="secondary" size="md" block onPress={logout} />}
    >
      {error ? <Notice text={error} /> : null}

      <View style={{ gap: t.space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>家庭成員・{members.length} 人</Text>
          {isAdmin ? <Button label="邀請家人" size="sm" variant="outline" onPress={openInvite} testID="invite-open" /> : null}
        </View>
        {isAdmin && members.length > 1 ? <SwipeHint text="← 向左滑可變更角色或移除" /> : null}
        <SwipeGroup>
          {members.map((m) => {
            const me = m.userId === user?.id;
            const body = (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <View style={{ width: 36, height: 36, borderRadius: t.radius.pill, backgroundColor: t.accentTint, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={[t.type.bodyStrong, { color: t.accent }]}>{m.displayName.slice(0, 1)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{m.displayName}{me ? '（你）' : ''}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{m.role === 'Admin' ? '管理者' : '成員'}</Text>
                </View>
              </View>
            );
            if (!isAdmin || me) {
              return (
                <View key={m.id} testID={`member-${m.displayName}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>
                  {body}
                </View>
              );
            }
            return (
              <SwipeRow
                key={m.id}
                id={m.id}
                testID={`member-${m.displayName}`}
                actions={[
                  { label: m.role === 'Admin' ? '設為成員' : '設為管理者', icon: '★', onPress: () => changeRole(m) },
                  { label: '移除', icon: '✕', onPress: () => remove(m) },
                ]}
              >
                {body}
              </SwipeRow>
            );
          })}
        </SwipeGroup>
      </View>

      <View style={{ gap: t.space[2] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>模組</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {modules.filter((m) => !m.comingSoon).map((m) => (
            <View key={m.key} style={{ paddingHorizontal: t.space[3], minHeight: 32, justifyContent: 'center', borderRadius: t.radius.pill, backgroundColor: m.isEnabled ? t.accentTint : t.c.surfaceSubtle }}>
              <Text style={[t.type.label, { color: m.isEnabled ? t.c.inventoryStrong : t.c.muted }]}>{m.name}{m.isEnabled ? '' : '（未啟用）'}</Text>
            </View>
          ))}
        </View>
      </View>

      <Button label="離開家庭" variant="danger-outline" size="sm" onPress={leave} style={{ alignSelf: 'flex-start' }} />

      <BottomSheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="邀請家人"
        footer={<Button label="完成" block onPress={() => setInviteOpen(false)} />}
        testID="invite-sheet"
      >
        <Text style={[t.type.body, { color: t.c.ink2 }]}>請家人在「我有邀請碼」輸入下面的 6 碼。重新產生後，舊的邀請碼會立即失效。</Text>
        {invite ? <InviteCode invite={invite} /> : null}
        <Button label="重新產生" variant="outline" size="md" onPress={openInvite} />
      </BottomSheet>
    </Screen>
  );
}
