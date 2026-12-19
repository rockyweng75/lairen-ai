import { lentLabel, type LoanRow } from '@home/shared';
import { useRouter } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { Icon } from '../../../../components/Icon';
import { useSession } from '../../../../data/session';
import { liveRows } from '../../../../data/sync';
import { useToday } from '../../../../data/today';
import { useTheme } from '../../../../theme';

/**
 * 物品／設備頁上方的借出狀態（issue 112）：「借給 王家・12/5 到期」，逾期改成警示色；點一下到親友圈。
 * 借出狀態是自家紀錄（circleLoan，全家看得到），沒有借出時不顯示。
 */
export function LentBanner({ itemId }: { itemId: string }) {
  const t = useTheme();
  const router = useRouter();
  const today = useToday();
  const { sync } = useSession();
  const lent = liveRows<LoanRow>(sync, 'circleLoan').find((l) => l.itemId === itemId && l.status === 'lent');
  if (!lent) return null;
  const { text, overdue } = lentLabel(lent.borrowerNick, lent.dueDate, today);
  const color = overdue ? t.c.danger : t.c.warning;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${text}，查看借用`} onPress={() => router.push(`/circles/${lent.circle}` as never)} testID="item-lent-banner"
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], backgroundColor: overdue ? t.c.dangerTint : t.c.warningTint, borderRadius: t.radius.lg, padding: t.space[3] }}>
      <Icon name="family" size={20} color={color} />
      <Text style={[t.type.bodyStrong, { color, flex: 1 }]} testID="item-lent-banner-text">{text}</Text>
      <Text style={[t.type.control, { color: t.accent }]}>查看借用</Text>
    </Pressable>
  );
}
