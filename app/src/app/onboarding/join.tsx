import { isValidInviteCode, normalizeInviteCode, type InvitationPreview } from '@home/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, FormField, Notice, Screen } from '../../components';
import { api, ApiError } from '../../data/api';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

/** 加入路徑：輸入 6 碼 → 確認家庭與稱呼 */
export default function JoinHousehold() {
  const t = useTheme();
  const { user, reloadHousehold } = useSession();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.field('code') ?? e.message : '發生錯誤，請稍後再試');
    } finally {
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      const c = normalizeInviteCode(code);
      if (!isValidInviteCode(c)) throw new ApiError({ type: 'local', title: '邀請碼是 6 碼英數字', status: 400 });
      setPreview(await api<InvitationPreview>('GET', `/invitations/${c}`));
    });

  const join = () =>
    run(async () => {
      await api('POST', `/invitations/${normalizeInviteCode(code)}/accept`, displayName.trim() ? { displayName: displayName.trim() } : {});
      await reloadHousehold();
    });

  if (!preview) {
    return (
      <Screen title="輸入邀請碼" subtitle="請家人在「家庭成員」產生邀請碼給你" footer={<Button label="下一步" block loading={busy} onPress={check} testID="join-check" />}>
        <Text style={[t.type.label, { color: t.c.muted }]}>步驟 1 / 2</Text>
        <FormField
          label="邀請碼"
          value={code}
          onChangeText={(v) => setCode(normalizeInviteCode(v).slice(0, 6))}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={7}
          placeholder="6 碼"
          error={error}
          style={[t.type.code, { letterSpacing: 6, textAlign: 'center' }]}
          testID="join-code"
        />
      </Screen>
    );
  }

  return (
    <Screen
      title={`加入「${preview.householdName}」`}
      subtitle={preview.role === 'Admin' ? '你將以管理者身分加入' : '你將以成員身分加入'}
      footer={
        <>
          <Button label="加入這個家" block loading={busy} onPress={join} testID="join-submit" />
          <Button label="重新輸入" variant="secondary" size="md" block onPress={() => setPreview(null)} />
        </>
      }
    >
      <Text style={[t.type.label, { color: t.c.muted }]}>步驟 2 / 2</Text>
      {error ? <Notice text={error} /> : null}
      <View>
        <FormField label="你在這個家的稱呼" value={displayName} onChangeText={setDisplayName} maxLength={20} testID="join-name" />
      </View>
    </Screen>
  );
}
