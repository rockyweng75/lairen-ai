import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text } from 'react-native';
import { LOCKED_TEXT } from '../../../data/moduleLock';
import { useSession } from '../../../data/session';
import { useModuleLocks } from '../../../features/AppLock';
import { useTheme } from '../../../theme';
import { sampleNotes } from '../data';

/** 今天頁的範例模組卡片（模組啟用時才顯示；上鎖時不顯示內容） */
export function SampleTodayCard(_: { today: string }) {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const { hidden } = useModuleLocks();
  const locked = hidden.has('sample');
  const latest = useMemo(() => (locked ? null : sampleNotes(sync)[0] ?? null), [sync, locked]);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/sample')}
      testID="today-sample"
      style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[1] }}
    >
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>範例模組</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{locked ? LOCKED_TEXT : latest ? latest.text : '還沒有筆記，點一下新增'}</Text>
    </Pressable>
  );
}
