import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Toggle, useToast } from '../../../components';
import { useTheme } from '../../../theme';
import { askActivityPermission, healthGranted, healthStatus, requestHealth } from '../walk';

/**
 * issue 284 背景散步的開關（預設關閉，只存在這台裝置）：打開時才要求「體能活動」權限；可選擇連結 Health Connect（比較準、有距離）。
 * 網頁版、沒有內建計步器的手機顯示不支援。
 */
export function PetWalkSettings({ on, supported, onChange }: { on: boolean; supported: boolean; onChange: (on: boolean) => void }) {
  const t = useTheme();
  const toast = useToast();
  const [hc, setHc] = useState<'available' | 'update' | 'unavailable'>('unavailable');
  const [granted, setGranted] = useState(false);
  useEffect(() => {
    if (!supported || !on) return;
    setHc(healthStatus());
    void healthGranted().then(setGranted);
  }, [supported, on]);
  if (!supported) return <Text style={[t.type.caption, { color: t.c.muted }]} testID="pet-walk-unsupported">這台裝置不支援背景散步（需要 Android 手機的內建計步器）</Text>;
  const toggle = async (v: boolean) => {
    if (v && !(await askActivityPermission())) { toast.show({ message: '沒有「體能活動」權限，無法開啟背景散步' }); return; }
    onChange(v);
  };
  const link = async () => {
    const ok = await requestHealth();
    setGranted(ok);
    toast.show({ message: ok ? '已連結 Health Connect' : '沒有取得 Health Connect 的步數與距離權限' });
  };
  return (
    <View style={{ gap: t.space[3] }} testID="pet-walk-settings">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>背景散步</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>按「去散步」後手機可以關螢幕放口袋，回家時記步數、時間與距離（不含位置）並同步給家人</Text>
        </View>
        <Toggle value={on} onValueChange={(v) => void toggle(v)} accessibilityLabel="背景散步" testID="pet-walk-toggle" />
      </View>
      {on && hc !== 'unavailable' ? (
        granted ? <Text style={[t.type.caption, { color: t.c.muted }]}>已連結 Health Connect：步數與距離以 Health Connect 為準（含手錶）</Text>
          : hc === 'update' ? <Text style={[t.type.caption, { color: t.c.muted }]}>Health Connect 需要更新後才能連結</Text>
            : <Button label="連結 Health Connect" icon="heart" variant="outline" onPress={() => void link()} block testID="pet-walk-health" />
      ) : null}
    </View>
  );
}
