import { APP_NAME, circleCodeType, decodeInvite, isBackupCode } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Button, FormField, Notice, Screen } from '../../components';
import { InviteScanner } from '../../features/InviteScanner';
import { driveAccount, useGoogleSignIn } from '../../data/gdriveAuth';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

/**
 * 加入家庭：掃描家人手機上的 QR Code（或貼上文字邀請碼）→ 輸入稱呼 → 從同步管道取得家裡的資料。
 * 也接受「家庭金鑰備份碼」（#56 換手機）：輸入通關密語後以同一位成員加入。
 */
/** #95 親友圈的碼不是家人邀請 */
const CIRCLE_HINT = '這是親友圈的邀請碼：請先建立或加入自己的家庭，再到「家庭與設定 → 親友圈」加入';

export default function JoinHousehold() {
  const t = useTheme();
  const router = useRouter();
  const { joinWithInvite, restoreFromBackup } = useSession();
  const [passphrase, setPassphrase] = useState('');
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const invite = decodeInvite(code);
  const backup = !invite && isBackupCode(code);
  const needsGoogle = invite?.sync?.kind === 'gdrive';
  /** 「加入我的另一台裝置」：沿用原本的成員，不用填稱呼 */
  const asDevice = !!(invite?.member && invite.pair);
  const google = useGoogleSignIn();
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  useEffect(() => { if (needsGoogle) void driveAccount().then((a) => setGoogleEmail(a ? a.email ?? '' : null)); }, [needsGoogle]);

  if (scanning) {
    return (
      <InviteScanner
        onScanned={(v) => {
          setScanning(false);
          setCode(v);
          setError(decodeInvite(v) || isBackupCode(v) ? null : circleCodeType(v) ? CIRCLE_HINT : `這不是${APP_NAME}的邀請 QR Code`);
        }}
        onCancel={() => setScanning(false)}
      />
    );
  }

  return (
    <Screen
      title={invite ? `加入「${invite.name}」` : backup ? '從備份還原' : '加入家人的家'}
      subtitle={invite ? (asDevice ? '這台會成為你的另一台裝置，個人帳也會轉過來' : '輸入你在這個家的稱呼') : backup ? '輸入匯出備份時設定的通關密語' : '請家人在「家庭 → 邀請家人」出示 QR Code'}
      footer={
        backup ? (
          <>
            {/Google/.test(error ?? '') ? (
              <Button label="登入 Google" block disabled={!google.ready} testID="join-google" onPress={async () => { setError(null); try { await google.signIn(); } catch (err) { setError(err instanceof Error ? err.message : '登入失敗'); } }} />
            ) : null}
            <Button
              label="還原並加入"
              block
              loading={busy}
              disabled={!passphrase}
              testID="join-restore"
              onPress={async () => {
                setBusy(true);
                setError(null);
                try {
                  await restoreFromBackup(code, passphrase);
                  setPassphrase('');
                } catch (e) {
                  setError(e instanceof Error ? e.message : '還原失敗');
                } finally {
                  setBusy(false);
                }
              }}
            />
            <Button label="重新輸入" variant="secondary" size="md" block onPress={() => { setCode(''); setPassphrase(''); setError(null); }} />
          </>
        ) : invite ? (
          <>
            {needsGoogle && googleEmail == null ? (
              <Button
                label="登入 Google"
                block
                disabled={!google.ready}
                testID="join-google"
                onPress={async () => {
                  setError(null);
                  try { const e = await google.signIn(); if (e !== null) setGoogleEmail(e); } catch (err) { setError(err instanceof Error ? err.message : '登入失敗'); }
                }}
              />
            ) : null}
            <Button
              label={asDevice ? '加入成為我的另一台裝置' : '加入這個家'}
              block
              loading={busy}
              disabled={needsGoogle && googleEmail == null}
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
      {error ? <Notice text={error} testID="join-error" /> : null}
      {backup ? (
        <>
          <Notice tone="info" text="還原後這台會以原本的成員加入，個人帳也看得到。舊手機如果還在，之後可以在「我的裝置」移除它。" />
          <FormField label="通關密語" value={passphrase} onChangeText={setPassphrase} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="join-backup-pass" />
        </>
      ) : invite ? (
        <>
          <View style={{ backgroundColor: t.accentTint, borderRadius: t.radius.lg, padding: t.space[4], gap: t.space[1] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.inventoryStrong }]}>{invite.name}</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>{invite.sync?.kind === 'relay' ? `經由家裡的伺服器同步（${invite.sync.url}）` : invite.sync?.kind === 'gdrive' ? '經由 Google 雲端硬碟共用資料夾同步' : '尚未設定同步方式'}</Text>
            {needsGoogle ? <Text style={[t.type.caption, { color: t.c.ink2 }]} testID="join-google-hint">{googleEmail != null ? `已登入 ${googleEmail || 'Google 帳號'}` : !google.configured ? '這個版本尚未設定 Google 用戶端 ID，無法加入' : '請先登入家人分享資料夾給你的 Google 帳號'}</Text> : null}
          </View>
          {asDevice ? <Notice tone="info" text="加入後，原本的裝置連上同步時會把你的個人帳金鑰加密轉給這台；轉好之前這台看不到原本的個人帳。" /> : <FormField label="你的稱呼" value={displayName} onChangeText={setDisplayName} maxLength={20} placeholder="例：媽媽" testID="join-name" />}
        </>
      ) : (
        <FormField
          label="或貼上文字邀請碼（換手機也可以貼上備份碼）"
          value={code}
          onChangeText={(v) => {
            setCode(v);
            setError(v && !decodeInvite(v) && !isBackupCode(v) ? (circleCodeType(v) ? CIRCLE_HINT : '邀請碼格式不正確') : null);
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
