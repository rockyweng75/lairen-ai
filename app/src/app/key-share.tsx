import { KEY_SHARE_CONSOLE, KEY_SHARE_LABEL, SHAREABLE_SERVICES, type KeyShareService } from '@home/shared';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Switch, Text, View } from 'react-native';
import { BackHeader, Button, ConfirmDialog, Notice, Screen, Section, useToast } from '../components';
import { loadOwnSecrets, mySharedServices, onOwnKeyChange, ownSecretFor, shareRows } from '../data/keyShare';
import { useSession } from '../data/session';
import { useKeyShare, useMemberName } from '../features/keyShare/useKeyShare';
import { useTheme } from '../theme';

/**
 * 家人共用金鑰（#93）：把這台的自備金鑰分享給家人（逐裝置端對端加密）、看家人分享給這台的金鑰。
 * 家人看不到金鑰內容；停止分享後各裝置刪除副本；被移除的裝置收不到之後更新的金鑰。
 */
export default function KeyShareScreen() {
  const t = useTheme();
  const toast = useToast();
  const { sync, deviceId, me, setKeyShare, setKeyShareOptOut, deviceRevoked } = useSession();
  const ks = useKeyShare();
  const name = useMemberName();
  const [have, setHave] = useState<Partial<Record<KeyShareService, boolean>>>({});
  const [confirm, setConfirm] = useState<KeyShareService | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reloadOwn = useCallback(() => {
    void loadOwnSecrets().then((own) => setHave(Object.fromEntries(SHAREABLE_SERVICES.map((s) => [s, !!ownSecretFor(s, own)]))));
  }, []);
  useEffect(() => { reloadOwn(); return onOwnKeyChange(reloadOwn); }, [reloadOwn]);

  const shared = new Set(mySharedServices(sync, deviceId));
  const versions = Object.fromEntries(shareRows(sync).filter((x) => x.ownerDevice === deviceId).map((x) => [x.service, x.version]));

  const toggle = async (service: KeyShareService, on: boolean) => {
    setError(null);
    try {
      await setKeyShare(service, on);
      toast.show({
        message: on ? `已分享「${KEY_SHARE_LABEL[service]}」給家人` : `已停止分享「${KEY_SHARE_LABEL[service]}」`,
        onUndo: async () => { await setKeyShare(service, !on); },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : '設定失敗');
    }
  };

  const consoles = [...shared].filter((s) => KEY_SHARE_CONSOLE[s]);

  return (
    <Screen>
      <BackHeader title="家人共用金鑰" />
      {deviceRevoked ? <Notice text="這台裝置已被移除，不能分享，也不會收到家人分享的金鑰。" testID="keyshare-revoked" /> : null}
      {error ? <Notice text={error} testID="keyshare-error" /> : null}

      <Section title="分享給家人" testID="keyshare-out">
        <Text style={[t.type.caption, { color: t.c.muted }]}>用每台家人裝置的公鑰各加密一份，只有那台解得開；同步伺服器與雲端硬碟只看到密文。家庭金鑰、個人帳金鑰與同步權杖不能分享。</Text>
        {SHAREABLE_SERVICES.map((s) => {
          const on = shared.has(s);
          return (
            <View key={s} style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch, gap: t.space[2] }} testID={`keyshare-row-${s}`}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>{KEY_SHARE_LABEL[s]}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{on ? `已分享給家人（第 ${versions[s] ?? 1} 版）` : have[s] ? '只有這台在用' : '這台還沒有設定這把金鑰'}</Text>
              </View>
              <Switch
                value={on}
                disabled={deviceRevoked || (!on && !have[s])}
                onValueChange={(v) => { if (v) setConfirm(s); else void toggle(s, false); }}
                trackColor={{ true: t.accent, false: t.c.fieldBorder }}
                accessibilityLabel={`分享「${KEY_SHARE_LABEL[s]}」給家人`}
                testID={`keyshare-toggle-${s}`}
              />
            </View>
          );
        })}
        {consoles.length ? (
          <View style={{ gap: t.space[2] }}>
            <Text style={[t.type.caption, { color: t.c.muted }]}>移除家人或裝置後，對方之後收不到你更新的金鑰，但可能還保有目前這把；建議到服務商後台換新金鑰（換好後在這台更新，家人會自動收到新的）。</Text>
            {consoles.map((s) => <Button key={s} label={`前往 ${KEY_SHARE_LABEL[s].split('（')[0]} 後台`} icon="open" size="sm" variant="outline" onPress={() => void Linking.openURL(KEY_SHARE_CONSOLE[s]!)} testID={`keyshare-console-${s}`} />)}
          </View>
        ) : null}
      </Section>

      <Section title="家人分享給這台" testID="keyshare-in">
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>使用家人分享的金鑰</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>自己有填的金鑰一律優先。關閉後這台只用自己的金鑰。</Text>
          </View>
          <Switch
            value={!(ks?.optOut ?? false)}
            onValueChange={(v) => { void setKeyShareOptOut(!v).then(() => toast.show({ message: v ? '已改成使用家人分享的金鑰' : '已改成只用自己的金鑰', onUndo: async () => { await setKeyShareOptOut(v); } })); }}
            trackColor={{ true: t.accent, false: t.c.fieldBorder }}
            accessibilityLabel="使用家人分享的金鑰"
            testID="keyshare-use-shared"
          />
        </View>
        {ks?.in.length ? ks.in.map((r) => (
          <Text key={r.shareId} style={[t.type.control, { color: t.c.ink2 }]} testID={`keyshare-in-${r.service}`}>{KEY_SHARE_LABEL[r.service]}・由 {name(r.owner)} 分享</Text>
        )) : null}
        {ks?.waiting.map((w) => (
          <Text key={w.shareId} style={[t.type.control, { color: t.c.muted }]} testID={`keyshare-wait-${w.service}`}>{KEY_SHARE_LABEL[w.service]}・等待 {name(w.owner)} 的裝置分享</Text>
        ))}
        {!ks?.in.length && !ks?.waiting.length ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="keyshare-in-empty">家人還沒有分享金鑰給這台。</Text> : null}
        <Text style={[t.type.caption, { color: t.c.muted }]}>你看不到家人分享的金鑰內容，只會用來查資料；使用時會用到對方的額度與費用。</Text>
      </Section>

      <ConfirmDialog
        visible={!!confirm}
        title={confirm ? `分享「${KEY_SHARE_LABEL[confirm]}」給家人？` : ''}
        message={'・家人使用時會用你的額度與費用\n・被移除的家人或裝置仍可能保有這把金鑰，移除後建議到服務商後台換新金鑰\n・家人看不到金鑰內容，只會顯示「由 ' + (name(null) === '家人' ? '你' : '你') + ' 分享」'}
        confirmLabel="分享給家人"
        onConfirm={() => { const s = confirm!; setConfirm(null); void toggle(s, true); }}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
