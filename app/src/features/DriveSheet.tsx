import { APP_NAME, parseFolderId } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { GuideLink } from './GuideSheet';
import { BottomSheet, Button, FormField, Notice, SegmentedControl } from '../components';
import { driveAccount, signOutDrive, useGoogleSignIn } from '../data/gdriveAuth';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

/**
 * 設定同步管道 A：登入 Google → 建立新資料夾，或貼上家人分享的資料夾連結。
 * 資料夾裡只有加密檔案；Google 看得到檔案，但看不到內容。
 */
export function DriveSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const t = useTheme();
  const { configureDrive } = useSession();
  const google = useGoogleSignIn();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [mode, setMode] = useState<'create' | 'existing'>('create');
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) { setError(null); void driveAccount().then((a) => setEmail(a ? a.email ?? '' : null)); }
  }, [visible]);

  const signIn = async () => {
    setError(null);
    try {
      const e = await google.signIn();
      if (e !== null) setEmail(e);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登入失敗');
    }
  };
  const save = async () => {
    setError(null);
    const id = mode === 'existing' ? parseFolderId(link) : null;
    if (mode === 'existing' && !id) return setError('請貼上 Google 雲端硬碟的資料夾連結');
    setBusy(true);
    try {
      const r = await configureDrive(id);
      onDone(mode === 'create' ? `已建立「${r.name}」，請在雲端硬碟把資料夾分享給家人` : `已連結「${r.name}」，開始同步`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '連結失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Google 雲端硬碟" testID="drive-sheet"
      footer={email != null ? <Button label={mode === 'create' ? '建立資料夾並開始同步' : '連結並開始同步'} block loading={busy} onPress={save} testID="drive-save" /> : undefined}>
      <Text style={[t.type.body, { color: t.c.ink2 }]}>家人共用一個雲端硬碟資料夾，每台裝置只放自己的加密檔案。延遲約數秒到一分鐘。</Text>
      <GuideLink id="drive" label="怎麼設定？" />
      {!google.configured ? (
        <Notice text="這個版本尚未設定 Google 用戶端 ID，無法登入。請在 app.json 的 extra.google 填入後重新建置（步驟見 docs/sync-design.md）。" testID="drive-unconfigured" />
      ) : email == null ? (
        <Button label="登入 Google" onPress={signIn} disabled={!google.ready} testID="drive-signin" />
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]} testID="drive-account">已登入 {email || 'Google 帳號'}</Text>
            <Button label="換帳號" size="sm" variant="secondary" onPress={async () => { await signOutDrive(); setEmail(null); }} />
          </View>
          <SegmentedControl value={mode} onChange={setMode} options={[{ value: 'create', label: '建立新資料夾' }, { value: 'existing', label: '使用已分享的資料夾' }]} testID="drive-mode" />
          {mode === 'existing' ? <FormField label="資料夾連結" value={link} onChangeText={setLink} autoCapitalize="none" placeholder="https://drive.google.com/drive/folders/…" testID="drive-link" /> : (
            <Text style={[t.type.caption, { color: t.c.muted }]}>會在你的雲端硬碟建立「{APP_NAME}-家庭名稱」資料夾。建立後到雲端硬碟把它分享給家人（編輯者），家人用邀請 QR Code 加入時登入被分享的帳號即可。</Text>
          )}
        </>
      )}
      {error ? <Notice text={error} testID="drive-error" /> : null}
    </BottomSheet>
  );
}
