import { formatBytes, relayActiveUrl, relayDiskLow, relayHealth, type RelayHealth } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, FormField, Notice, useToast } from '../components';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

/** issue 105 家裡的伺服器狀態：目前位址（家裡網路／外網）、版本、剩餘空間；版本過舊或空間不足時提示 */
export function RelayStatus({ url, alt, syncedAt }: { url: string; alt?: string; syncedAt?: string | null }) {
  const t = useTheme();
  const toast = useToast();
  const { setRelayAlt } = useSession();
  const [health, setHealth] = useState<RelayHealth | null | 'loading'>('loading');
  const [edit, setEdit] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void relayHealth(url).then((h) => { if (alive) setHealth(h); });
    return () => { alive = false; };
  }, [url, alt, syncedAt]);
  const activeUrl = relayActiveUrl(url);
  const where = alt && activeUrl === alt.replace(/\/+$/, '') ? '外網' : '家裡網路';
  const h = health === 'loading' ? null : health;
  return (
    <View style={{ gap: t.space[2] }} testID="relay-status">
      <Text style={[t.type.caption, { color: t.c.muted }]} testID="relay-health">
        {health === 'loading' ? '檢查伺服器狀態…' : !h ? '目前連不上伺服器' : [`經由${where}`, h.version ? `版本 ${h.version}` : '版本未知', h.free !== null ? `剩餘空間 ${formatBytes(h.free)}` : null].filter(Boolean).join('・')}
      </Text>
      {h?.outdated ? <Notice tone="info" text={`家裡的伺服器版本較舊${h.version ? `（${h.version}）` : ''}，請在 NAS 更新中繼映像（docker compose pull 後重新啟動）。`} testID="relay-outdated" /> : null}
      {h && relayDiskLow(h) ? <Notice text={`家裡的伺服器空間快滿了（剩 ${formatBytes(h.free!)}），請清出空間，否則照片與資料可能同步失敗。`} testID="relay-disk-low" /> : null}
      <Text style={[t.type.caption, { color: t.c.muted }]} testID="relay-alt">{alt ? `外出用網址：${alt}` : '還沒有外出用網址：離開家裡網路就不會同步'}</Text>
      <View style={{ flexDirection: 'row' }}>
        <Button label={alt ? '修改外出用網址' : '設定外出用網址'} size="sm" variant="outline" onPress={() => { setError(null); setEdit(alt ?? 'https://'); }} testID="relay-alt-edit" />
      </View>
      <BottomSheet visible={edit !== null} onClose={() => setEdit(null)} title="外出用網址" testID="relay-alt-sheet"
        footer={<Button label="儲存" block testID="relay-alt-save" onPress={async () => {
          try {
            await setRelayAlt(edit ?? '');
            setEdit(null);
            toast.show({ message: edit && edit.trim().length > 'https://'.length ? '已儲存外出用網址' : '已移除外出用網址' });
          } catch (e) {
            setError(e instanceof Error ? e.message : '儲存失敗');
          }
        }} />}>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>在家裡網路連不上伺服器時，自動改用這個網址（例如 Tailscale 的 https 網址）。只改這台裝置；之後產生的邀請碼會帶給家人。</Text>
        <FormField label="網址（清空＝移除）" value={edit ?? ''} onChangeText={setEdit} autoCapitalize="none" keyboardType="url" placeholder="https://nas.example.ts.net" testID="relay-alt-input" />
        {error ? <Notice text={error} /> : null}
      </BottomSheet>
    </View>
  );
}
