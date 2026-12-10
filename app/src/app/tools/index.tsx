import { useRouter } from 'expo-router';
import { Text } from 'react-native';
import { BackHeader, Screen, SettingsGroup, SettingsRow } from '../../components';
import { isModuleOn } from '../../data/modules';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

/** 日常小工具（#65）：全部在手機上計算；寫入（加採購、記帳、設備功率）都要確認並可復原 */
export default function ToolsHome() {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const go = (path: string) => router.push(path as never);
  return (
    <Screen>
      <BackHeader title="小工具" />
      <SettingsGroup title="買東西" testID="tools-buy">
        <SettingsRow icon="compare" label="賣場比價" detail="換算每單位價格，和以前買的價錢比" onPress={() => go('/tools/compare')} testID="tools-compare" />
        <SettingsRow icon="split" label="分帳" detail="平均、依比例或各付各的，可記進家計簿" onPress={() => go('/tools/split')} testID="tools-split" />
      </SettingsGroup>
      <SettingsGroup title="家裡" testID="tools-home">
        <SettingsRow icon="timer" label="計時器" detail="煮飯、燉煮、洗衣、烘衣，可同時多個" onPress={() => go('/tools/timers')} testID="tools-timers" />
        <SettingsRow icon="utility" label="新設備耗電評估" detail="買電器前比一比：每年多付多少電費、幾年回本" onPress={() => go('/tools/power')} testID="tools-power" />
        {isModuleOn(sync, 'vehicle') ? <SettingsRow icon="fuel" label="油耗" detail="在車輛「統計」看每公升公里數與每公里成本" onPress={() => go('/vehicle/stats')} testID="tools-fuel" /> : null}
      </SettingsGroup>
      <Text style={[t.type.caption, { color: t.c.muted }]}>小工具只在這台手機上計算，不連網。</Text>
    </Screen>
  );
}
