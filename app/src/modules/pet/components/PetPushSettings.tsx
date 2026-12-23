import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Card, useToast, Toggle } from '../../../components';
import { Icon } from '../../../components/Icon';
import { isModuleOn } from '../../../data/modules';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { DEFAULT_PET_PREFS, loadPetPrefs, savePetPrefs, type PetPrefs } from './prefs';

/** issue 200 通知設定的「電子寵物」：自己的寵物生病、病倒、缺需求；家人的寵物病倒（設定只存在這台裝置） */
export function PetPushSettings() {
  const t = useTheme();
  const toast = useToast();
  const { sync } = useSession();
  const [prefs, setPrefs] = useState<PetPrefs | null>(null);
  useEffect(() => { void loadPetPrefs().then(setPrefs); }, []);
  if (!isModuleOn(sync, 'pet') || !prefs) return null;
  const set = (p: Partial<PetPrefs>, msg: string) => {
    const prev = prefs, next = { ...DEFAULT_PET_PREFS, ...prefs, ...p };
    setPrefs(next);
    void savePetPrefs(next);
    toast.show({ message: msg, onUndo: () => { setPrefs(prev); void savePetPrefs(prev); } });
  };
  const row = (label: string, hint: string, on: boolean, onChange: (v: boolean) => void, testID: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.body, { color: t.c.ink }]}>{label}</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]}>{hint}</Text>
      </View>
      <Toggle value={on} onValueChange={onChange} accessibilityLabel={label} testID={testID} />
    </View>
  );
  const mine = prefs.pushMine !== false, family = prefs.pushFamily !== false, need = prefs.pushNeed !== false;
  return (
    <Card style={{ gap: t.space[3] }} testID="ns-pet">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Icon name="pet" size={20} color={t.c.ink2} />
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>電子寵物</Text>
      </View>
      {row('我的寵物', '生病、病倒時提醒（病倒滿 18 小時再提醒一次）', mine, (v) => set({ pushMine: v }, v ? '已開啟我的寵物提醒' : '已關閉我的寵物提醒'), 'ns-pet-mine')}
      {row('我的寵物需要照顧', '肚子餓、想洗澡、想睡覺、想找人玩時提醒', need, (v) => set({ pushNeed: v }, v ? '已開啟需要照顧提醒' : '已關閉需要照顧提醒'), 'ns-pet-need')}
      {row('家人的寵物', '家人的寵物病倒時提醒', family, (v) => set({ pushFamily: v }, v ? '已開啟家人的寵物提醒' : '已關閉家人的寵物提醒'), 'ns-pet-family')}
      <Text style={[t.type.caption, { color: t.c.muted }]}>只在這台裝置排程，不經過中繼；同一隻同一種狀態 12 小時內只提醒一次；勿擾時段延到結束後</Text>
    </Card>
  );
}
