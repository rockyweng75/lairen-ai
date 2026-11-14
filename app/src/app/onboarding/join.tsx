import { decodeInvite } from '@home/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Button, FormField, Notice, Screen } from '../../components';
import { InviteScanner } from '../../features/InviteScanner';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

/** 加入家庭：掃描家人手機上的 QR Code（或貼上文字邀請碼）→ 輸入稱呼 → 從同步管道取得家裡的資料 */
export default function JoinHousehold() {
  const t = useTheme();
  const router = useRouter();
  const { joinWithInvite } = useSession();
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const invite = decodeInvite(code);

  if (scanning) {
    return (
      <InviteScanner
        onScanned={(v) => {
          setScanning(false);
          setCode(v);
          setError(decodeInvite(v) ? null : '這不是居家倉管的邀請 QR Code');
        }}
        onCancel={() => setScanning(false)}
      />
    );
  }

  return (
    <Screen
      title={invite ? `加入「${invite.name}」` : '加入家人的家'}
      subtitle={invite ? '輸入你在這個家的稱呼' : '請家人在「家庭 → 邀請家人」出示 QR Code'}
      footer={
        invite ? (
          <>
            <Button
              label="加入這個家"
              block
              loading={busy}
              testID="join-submit"
              onPress={async () => {
                setBusy(true);
                setError(null);
                try {
                  await joinWithInvite(code, displayName);
                } catch (e) {
                  setError(e instanceof Error ? e.message : '加入失敗');
                } finally {
                  setBusy(false);
                }
              }}
            />
            <Button label="重新掃描" variant="secondary" size="md" block onPress={() => setCode('')} />
          </>
        ) : (
          <>
            {Platform.OS !== 'web' ? <Button label="掃描 QR Code" block onPress={() => setScanning(true)} testID="join-scan" /> : null}
            <Button label="返回" variant="secondary" size="md" block onPress={() => router.back()} />
          </>
        )
      }
    >
      {error ? <Notice text={error} /> : null}
      {invite ? (
        <>
          <View style={{ backgroundColor: t.accentTint, borderRadius: t.radius.lg, padding: t.space[4], gap: t.space[1] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.inventoryStrong }]}>{invite.name}</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>{invite.sync?.kind === 'relay' ? `經由家裡的伺服器同步（${invite.sync.url}）` : '尚未設定同步方式'}</Text>
          </View>
          <FormField label="你的稱呼" value={displayName} onChangeText={setDisplayName} maxLength={20} placeholder="例：媽媽" testID="join-name" />
        </>
      ) : (
        <FormField
          label="或貼上文字邀請碼"
          value={code}
          onChangeText={(v) => {
            setCode(v);
            setError(v && !decodeInvite(v) ? '邀請碼格式不正確' : null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          placeholder="homeinv1:…"
          style={{ minHeight: 88, textAlignVertical: 'top', paddingTop: t.space[2] }}
          testID="join-code"
        />
      )}
    </Screen>
  );
}
