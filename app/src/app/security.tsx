import { passphraseProblem } from '@home/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Share, Switch, Text, View } from 'react-native';
import { BackHeader, BottomSheet, Button, Card, ConfirmDialog, FormField, Notice, QrCode, Screen, Section, useToast } from '../components';
import { getSecurityState, LEVEL_INFO, levelProblem, setRememberByok, setSecurityLevel, type SecurityLevel, type SecurityState } from '../data/secrets';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

const LEVELS: SecurityLevel[] = ['basic', 'standard', 'enhanced', 'highest'];

/**
 * 安全性（#56；等級選擇預留給 #59）：安全等級（基本／標準，加強與最高之後開放）、本機資料加密狀態、
 * 網頁版提醒與「記住自備金鑰」、加密匯出家庭金鑰（換手機用）。
 */
export default function SecuritySettings() {
  const t = useTheme();
  const toast = useToast();
  const { secret, exportBackup, household } = useSession();
  const [state, setState] = useState<SecurityState | null>(null);
  const [confirm, setConfirm] = useState<SecurityLevel | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const sync = secret?.sync?.kind ?? null;

  const refresh = useCallback(() => getSecurityState().then(setState, () => setState(null)), []);
  useEffect(() => { void refresh(); }, [refresh]);

  const apply = async (level: SecurityLevel) => {
    setConfirm(null);
    setError(null);
    setProgress('準備中');
    try {
      const r = await setSecurityLevel(level, { sync }, setProgress);
      toast.show({ message: `已改成「${LEVEL_INFO[level].label}」` });
      if (r.failed) setError(`有 ${r.failed} 筆資料解不開（可能是舊手機的資料），已保留原樣，同步時會從家人那邊再取得。`);
    } catch (e) {
      setError(e instanceof Error ? `切換沒有完成：${e.message}。下次開啟 App 會繼續。` : '切換沒有完成，下次開啟 App 會繼續。');
    } finally {
      setProgress(null);
      void refresh();
    }
  };

  const closeExport = () => {
    setExportOpen(false);
    setPass('');
    setPass2('');
    setPassError(null);
    setCode(null);
  };
  const makeBackup = async () => {
    const problem = passphraseProblem(pass, pass2);
    if (problem) return setPassError(problem);
    setPassError(null);
    setBusy(true);
    try {
      setCode(await exportBackup(pass));
      setPass('');
      setPass2('');
    } catch (e) {
      setPassError(e instanceof Error ? e.message : '產生失敗');
    } finally {
      setBusy(false);
    }
  };

  const web = state?.platform === 'web';
  const dataLine = !state ? '讀取中' : state.dataMode === 'encrypted' ? (state.done ? '已加密（AES-256-GCM）' : '加密中，下次開啟會繼續') : state.done ? '未加密（基本等級）' : '解除加密中，下次開啟會繼續';

  return (
    <Screen>
      <BackHeader title="安全性" />
      {web ? <Notice tone="info" text="網頁版較不安全，建議只在自己的電腦使用。加密金鑰鎖在這個瀏覽器裡，但同一個網站上的惡意程式或擴充功能仍可能讀到資料。" testID="security-web-notice" /> : null}
      {state?.weak ? <Notice text={`加密較弱：${state.weak}`} testID="security-weak" /> : null}
      {error ? <Notice text={error} testID="security-error" /> : null}

      <Section title="安全等級" testID="security-levels">
        <Text style={[t.type.caption, { color: t.c.muted }]}>每台裝置各自設定。金鑰、權杖與自備金鑰在每個等級都加密保存。</Text>
        {LEVELS.map((lv) => {
          const info = LEVEL_INFO[lv];
          const problem = state ? levelProblem(lv, { platform: state.platform, sync }) : '讀取中';
          const selected = state?.level === lv;
          const disabled = !!problem || !!progress;
          return (
            <Pressable
              key={lv}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled }}
              disabled={disabled || selected}
              onPress={() => setConfirm(lv)}
              testID={`security-level-${lv}`}
            >
              <Card style={{ borderColor: selected ? t.accent : t.c.border, opacity: disabled && !selected ? 0.6 : 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{info.label}</Text>
                  {selected ? <Text style={[t.type.caption, { color: t.accent }]}>使用中</Text> : problem ? <Text style={[t.type.caption, { color: t.c.muted }]}>{problem}</Text> : null}
                </View>
                <Text style={[t.type.control, { color: t.c.ink2 }]}>{info.summary}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>代價：{info.cost}</Text>
              </Card>
            </Pressable>
          );
        })}
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="security-data-state">本機資料：{progress ? `轉換中（${progress}）` : dataLine}</Text>
      </Section>

      {web ? (
        <Section title="自備金鑰">
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>在這台電腦記住自備金鑰</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>線上模型、生活資訊的金鑰。關閉時只保留到關閉分頁為止。</Text>
            </View>
            <Switch
              value={state?.rememberByok ?? false}
              onValueChange={(v) => { void setRememberByok(v).then(() => { toast.show({ message: v ? '已記住自備金鑰' : '已改成只保留到關閉分頁' }); return refresh(); }); }}
              trackColor={{ true: t.accent, false: t.c.fieldBorder }}
              accessibilityLabel="在這台電腦記住自備金鑰"
              testID="security-remember-byok"
            />
          </View>
        </Section>
      ) : null}

      <Section title="換手機">
        <Text style={[t.type.caption, { color: t.c.muted }]}>
          {web ? '' : '這台手機的資料不會跟著 Android 備份。'}換手機時可以請家人的裝置重新同步，或先在這裡加密匯出家庭金鑰，新手機在「加入家庭」貼上備份碼並輸入通關密語。
        </Text>
        <Button label="加密匯出家庭金鑰" icon="key" variant="outline" size="md" disabled={!household || !secret} onPress={() => setExportOpen(true)} testID="backup-open" />
      </Section>

      <ConfirmDialog
        visible={!!confirm}
        title={confirm ? `改成「${LEVEL_INFO[confirm].label}」？` : ''}
        message={confirm ? `${LEVEL_INFO[confirm].summary}\n\n代價：${LEVEL_INFO[confirm].cost}\n\n會在這台裝置就地轉換現有資料，過程中可以關閉 App，下次開啟會繼續。` : ''}
        confirmLabel="切換"
        onConfirm={() => confirm && void apply(confirm)}
        onCancel={() => setConfirm(null)}
      />

      <BottomSheet
        visible={exportOpen}
        onClose={closeExport}
        title="加密匯出家庭金鑰"
        testID="backup-sheet"
        footer={code ? <Button label="完成" block onPress={closeExport} testID="backup-done" /> : <Button label="產生備份碼" block loading={busy} onPress={() => void makeBackup()} testID="backup-create" />}
      >
        {code ? (
          <>
            <Text style={[t.type.control, { color: t.c.ink2 }]}>新手機在「加入家庭」掃描或貼上這個備份碼，再輸入通關密語。</Text>
            <QrCode value={code} testID="backup-qr" />
            <Text selectable numberOfLines={3} style={[t.type.caption, { color: t.c.muted }]} testID="backup-text">{code}</Text>
            <Button label="分享備份碼" variant="outline" size="md" onPress={() => void Share.share({ message: code }).catch(() => 0)} testID="backup-share" />
            <Notice tone="info" text="備份碼加上通關密語就能取得家庭金鑰與同步權杖。請和通關密語分開保存；忘記通關密語就無法還原。" />
          </>
        ) : (
          <>
            <Text style={[t.type.control, { color: t.c.ink2 }]}>備份碼包含家庭金鑰、同步設定與你的個人帳金鑰，不含這台裝置的私鑰。</Text>
            <FormField label="通關密語" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" hint="至少 10 個字，建議用一句只有你知道的話" testID="backup-pass" />
            <FormField label="再輸入一次" value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" error={passError ?? undefined} testID="backup-pass2" />
            <Text style={[t.type.caption, { color: t.c.muted }]}>產生時需要幾秒鐘（加密用的運算故意比較慢，讓別人難以猜出通關密語）。</Text>
          </>
        )}
      </BottomSheet>
    </Screen>
  );
}
