import { RETIRED_LABEL, type VehicleRetired } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { Button, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { Icon } from '../../../components/Icon';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { compulsoryLapses, type VehicleRow } from '../data';
import { useTheme } from '../../../theme';

/**
 * issue 165-B 首頁「今天」置頂警示：強制險已過期的車（只寫車名、到期日與天數，不寫保單號碼）。
 * 「續保」開保險頁的續保表單；左滑「已出售／不再使用」停用這台車（不再提醒、不出現在調配），可復原。
 */
export function VehicleLapseCards({ aboveNav }: { aboveNav?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const today = useToday();
  const list = useMemo(() => compulsoryLapses(sync, today), [sync, today]);
  if (!list.length) return null;
  const retire = (v: VehicleRow, kind: VehicleRetired) => {
    const m = mutations.retireVehicle(v, kind, today);
    mutate(m);
    toast.show({ aboveNav, message: `已把「${v.name}」標記為${RETIRED_LABEL[kind]}，不再提醒`, onUndo: async () => mutate(m.undo) });
  };
  return (
    <SwipeGroup>
      {list.map(({ vehicle: v, lapse }) => (
        <SwipeRow key={v.id} id={`lapse:${v.id}`} testID={`home-lapse-${v.name}`} onPress={() => router.push(`/vehicle/insurance?vehicle=${v.id}&renew=${lapse.policyId}` as never)}
          actions={[{ label: '已出售', icon: 'sell', onPress: () => retire(v, 'sold') }, { label: '不再使用', icon: 'stop', color: t.c.ink2, onPress: () => retire(v, 'unused') }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
            <Icon name="warning" size={22} color={t.c.danger} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.danger }]}>{`${v.name}強制險已過期 ${lapse.daysOver} 天`}</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{`${formatDate(lapse.endDate)} 到期・沒有有效的強制險不能開車上路`}</Text>
            </View>
            <Button label="續保" size="sm" onPress={() => router.push(`/vehicle/insurance?vehicle=${v.id}&renew=${lapse.policyId}` as never)} testID={`home-lapse-renew-${v.name}`} />
          </View>
        </SwipeRow>
      ))}
    </SwipeGroup>
  );
}
