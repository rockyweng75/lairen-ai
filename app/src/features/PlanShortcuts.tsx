import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Icon, type IconName } from '../components/Icon';
import { useTheme } from '../theme';

/** 家庭計劃月曆頁首的捷徑（#80）：紀念日、出席調查等不放在底部分頁的頁面 */
const LINKS: Array<{ href: string; icon: IconName; label: string; testID: string }> = [
  { href: '/anniversaries', icon: 'anniversary', label: '紀念日', testID: 'plans-anniversaries' },
  { href: '/polls', icon: 'poll', label: '出席調查', testID: 'plans-polls' },
  { href: '/calendar-sync', icon: 'calendarSync', label: '同步到手機月曆', testID: 'plans-calendar-sync' },
];

export function PlanShortcuts() {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', gap: t.space[3] }}>
      {LINKS.map((l) => (
        <Pressable key={l.href} accessibilityRole="button" accessibilityLabel={l.label} onPress={() => router.push(l.href as never)} hitSlop={8} testID={l.testID}>
          <Icon name={l.icon} size={22} color={t.c.ink2} />
        </Pressable>
      ))}
    </View>
  );
}
