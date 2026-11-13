import { createHouseholdSchema, MODULE_REGISTRY, type InvitationDto, type ModuleKey } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, FormField, InviteCode, Notice, Screen } from '../../components';
import { api } from '../../data/api';
import { useSession } from '../../data/session';
import { useForm } from '../../data/useForm';
import { useTheme } from '../../theme';

type Step = 'name' | 'modules' | 'invite';
const STEP_NO: Record<Step, number> = { name: 1, modules: 2, invite: 3 };

/** 建立路徑（M0）：家庭名稱 → 選模組 → 邀請家人（可略過）。選空間、選常用物品在 M1 加入。 */
export default function CreateHousehold() {
  const t = useTheme();
  const { reloadHousehold } = useSession();
  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [modules, setModules] = useState<Set<ModuleKey>>(
    () => new Set(MODULE_REGISTRY.filter((m) => m.defaultEnabled && !m.required).map((m) => m.key)),
  );
  const [invite, setInvite] = useState<InvitationDto | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const form = useForm(createHouseholdSchema);

  const toggle = (k: ModuleKey) =>
    setModules((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  const create = () =>
    form.submit({ id: Crypto.randomUUID(), name, modules: [...modules] }, async (data) => {
      await api('POST', '/households', data);
      setStep('invite');
    });

  const makeInvite = async () => {
    setInviteError(null);
    try {
      setInvite(await api<InvitationDto>('POST', '/invitations', { role: 'Member' }));
    } catch (e) {
      setInviteError(e instanceof Error ? e.message : '產生失敗');
    }
  };

  const progress = <Text style={[t.type.label, { color: t.c.muted }]}>步驟 {STEP_NO[step]} / 3</Text>;

  if (step === 'name') {
    return (
      <Screen title="幫你的家取個名字" subtitle="家人加入時會看到這個名稱" footer={<Button label="下一步" block onPress={() => (name.trim() ? setStep('modules') : setNameError('請輸入家庭名稱'))} testID="name-next" />}>
        {progress}
        <FormField label="家庭名稱" placeholder="例如：翁家" value={name} onChangeText={(v) => {
          setName(v);
          setNameError(null);
        }} maxLength={30} error={nameError ?? form.errors.name} testID="household-name" />
      </Screen>
    );
  }

  if (step === 'modules') {
    return (
      <Screen
        title="要用哪些功能？"
        subtitle="之後可以在「模組」隨時開關，停用不會刪資料。"
        footer={<Button label="建立我的家" block loading={form.busy} onPress={create} testID="create-submit" />}
      >
        {progress}
        {form.formError ? <Notice text={form.formError} /> : null}
        {MODULE_REGISTRY.map((m) => {
          const on = m.required || modules.has(m.key);
          const disabled = m.required || m.comingSoon;
          return (
            <Pressable
              key={m.key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled }}
              disabled={disabled}
              onPress={() => toggle(m.key)}
              testID={`module-${m.key}`}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.row, padding: t.space[3],
                borderRadius: t.radius.lg, borderWidth: 1, borderColor: on ? t.accent : t.c.border,
                backgroundColor: on ? t.accentTint : t.c.surface, opacity: m.comingSoon ? 0.45 : 1,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{m.name}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{m.required ? '核心功能，一定會開啟' : m.comingSoon ? '即將推出' : on ? '已選擇' : '點一下選擇'}</Text>
              </View>
              <Text style={[t.type.bodyStrong, { color: on ? t.accent : t.c.muted }]}>{on ? '✓' : '＋'}</Text>
            </Pressable>
          );
        })}
      </Screen>
    );
  }

  return (
    <Screen
      title="邀請家人"
      subtitle="把邀請碼給家人，他們在「我有邀請碼」輸入就能加入。"
      footer={
        <>
          {invite ? null : <Button label="產生邀請碼" block onPress={makeInvite} testID="make-invite" />}
          <Button label={invite ? '完成' : '先略過'} variant={invite ? 'primary' : 'secondary'} block onPress={reloadHousehold} testID="finish" />
        </>
      }
    >
      {progress}
      {inviteError ? <Notice text={inviteError} /> : null}
      {invite ? <InviteCode invite={invite} /> : null}
    </Screen>
  );
}
