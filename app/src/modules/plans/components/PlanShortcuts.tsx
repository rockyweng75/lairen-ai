import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { HeaderAction } from '../../../components/HeaderAction';
import { type IconName } from '../../../components/Icon';
import { useTheme } from '../../../theme';

/** 家庭計劃月曆的頁內捷徑列（#80，issue 219 從頁首移下來）：紀念日、出席調查、同步月曆 */
const LINKS: Array<{ href: string; icon: IconName; label: string; a11y: string; testID: string }> = [
  { href: '/anniversaries', icon: 'anniversary', label: '紀念日', a11y: '紀念日', testID: 'plans-anniversaries' },
  { href: '/polls', icon: 'poll', label: '出席調查', a11y: '出席調查', testID: 'plans-polls' },
  { href: '/calendar-sync', icon: 'calendarSync', label: '同步月曆', a11y: '同步到手機月曆', testID: 'plans-calendar-sync' },
];

export function PlanShortcuts() {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space[4] }} testID="plans-shortcuts">
      {LINKS.map((l) => <HeaderAction key={l.href} icon={l.icon} label={l.label} accessibilityLabel={l.a11y} tone="accent" onPress={() => router.push(l.href as never)} testID={l.testID} />)}
    </View>
  );
}
