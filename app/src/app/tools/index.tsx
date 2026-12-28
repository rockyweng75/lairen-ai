import { useRouter } from 'expo-router';
import { Text } from 'react-native';
import { BackHeader, Screen, SettingsGroup, SettingsRow } from '../../components';
import { isModuleOn } from '../../data/modules';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

/** 日常小工具（#65）：全部在手機上計算；寫入（加採購、扣庫存、記帳、我的菜色）都要確認並可復原 */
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
      <SettingsGroup title="吃飯" testID="tools-eat">
        <SettingsRow icon="dining" label="晚餐轉盤" detail="今晚吃什麼？對照庫存、缺的加採購" onPress={() => go('/tools/dinner')} testID="tools-dinner" />
        <SettingsRow icon="dining" label="剩食料理" detail="快到期的食材可以煮什麼" onPress={() => go('/tools/leftovers')} testID="tools-leftovers" />
        <SettingsRow icon="edit" label="我的菜色" detail="從家常菜複製或自建，家人共用" onPress={() => go('/tools/dishes')} testID="tools-dishes" />
      </SettingsGroup>
      <SettingsGroup title="家裡" testID="tools-home">
        <SettingsRow icon="timer" label="計時器" detail="煮飯、燉煮、洗衣、烘衣，可同時多個" onPress={() => go('/tools/timers')} testID="tools-timers" />
        <SettingsRow icon="utility" label="新設備耗電評估" detail="買電器前比一比：一年用幾度、哪台最省電" onPress={() => go('/tools/power')} testID="tools-power" />
        <SettingsRow icon="magnifier" label="放大鏡" detail="相機放大看小字，可以開燈、停住畫面、念給你聽" onPress={() => go('/magnifier')} testID="tools-magnifier" />
        {isModuleOn(sync, 'vehicle') ? <SettingsRow icon="fuel" label="油耗" detail="在車輛「統計」看每公升公里數與每公里成本" onPress={() => go('/vehicle/stats')} testID="tools-fuel" /> : null}
      </SettingsGroup>
      <Text style={[t.type.caption, { color: t.c.muted }]}>小工具只在這台手機上計算，不連網。</Text>
    </Screen>
  );
}
