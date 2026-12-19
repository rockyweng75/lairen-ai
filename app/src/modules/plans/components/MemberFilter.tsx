import { ScrollView } from 'react-native';
import { Chip } from '../../../components';
import { useSession } from '../../../data/session';
import { liveRows } from '../../../data/sync';
import { useTheme } from '../../../theme';

/** 成員篩選：選某人顯示他的與全家的 */
export function MemberFilter({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const t = useTheme();
  const { sync } = useSession();
  const members = liveRows<{ id: string; displayName: string }>(sync, 'member');
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }}>
      <Chip role="radio" label="全家" selected={value === null} onPress={() => onChange(null)} testID="filter-all" />
      {members.map((m) => <Chip key={m.id} role="radio" label={m.displayName} selected={value === m.id} onPress={() => onChange(m.id)} testID={`filter-${m.displayName}`} />)}
    </ScrollView>
  );
}
