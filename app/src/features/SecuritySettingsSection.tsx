import type { KnownApp } from '@home/shared';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { SwipeGroup, SwipeRow, type ToastOptions } from '../components';
import { loadKnown, markKnown, securitySupported, unmarkKnown } from '../data/phoneSecurity';
import { useTheme } from '../theme';

/**
 * ＃292 助手設定 →「手機安全」：看「我認得」的 App、左滑取消（取消後下次檢查會再提醒）。
 * 只存在這台手機，不同步、不寫變更紀錄。沒有原生模組（網頁、iPhone）時不顯示。
 */
export function SecuritySettingsSection({ show }: { show: (o: ToastOptions) => void }) {
  const t = useTheme();
  const [known, setKnown] = useState<KnownApp[]>([]);
  const supported = securitySupported();
  const refresh = useCallback(async () => setKnown(await loadKnown()), []);
  useEffect(() => { if (supported) void refresh(); }, [supported, refresh]);
  if (!supported) return null;

  const cancel = async (k: KnownApp) => {
    setKnown(await unmarkKnown(k.pkg));
    show({ message: `已取消認得「${k.label}」，下次檢查會再提醒`, onUndo: async () => { await markKnown({ pkg: k.pkg, label: k.label, cert: k.cert, installer: null, system: false }); await refresh(); } });
  };

  return (
    <View style={{ gap: t.space[2] }} testID="security-settings">
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>手機安全</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>說「手機有沒有被監控」「有沒有木馬」，助手會找出拿了無障礙、裝置管理員等權限的陌生 App。按過「我認得」的 App 不再提醒；App 換了簽章時會再提醒。</Text>
      {known.length ? (
        <SwipeGroup>
          {known.map((k) => (
            <SwipeRow key={k.pkg} id={k.pkg} actions={[{ label: '取消', icon: 'delete', onPress: () => void cancel(k) }]} testID={`security-known-${k.pkg}`}>
              <View style={{ gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{k.label}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{k.pkg}</Text>
              </View>
            </SwipeRow>
          ))}
        </SwipeGroup>
      ) : <Text style={[t.type.body, { color: t.c.ink2 }]} testID="security-known-empty">還沒有認得的 App。</Text>}
      <Text style={[t.type.caption, { color: t.c.muted }]}>只存在這台手機，不同步給家人，也不會送出。</Text>
    </View>
  );
}
