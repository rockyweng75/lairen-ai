import { DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, PET_STAGE_NAMES, petLook, petTeaser, petTimeOfDay } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LOCKED_TEXT } from '../../data/moduleLock';
import { familyPetStatus, petViews } from '../../data/pet';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { useModuleLocks } from '../AppLock';
import { PetSceneImage } from './PetCard';

/** 今天頁的寵物卡（issue 147）：自己的寵物與全家狀態一句話；點進寵物頁。寵物模組上鎖時只寫「已上鎖」 */
export function PetTodayCard({ today }: { today: string }) {
  const t = useTheme();
  const router = useRouter();
  const { sync, me } = useSession();
  const { hidden } = useModuleLocks();
  const locked = hidden.has('pet');
  const status = useMemo(() => familyPetStatus(sync, today, hidden), [sync, today, hidden]);
  const mine = useMemo(() => (locked ? null : petViews(sync, today).find((p) => p.id === me?.id) ?? null), [sync, today, me?.id, locked]);
  const title = locked ? '電子寵物' : mine ? `${mine.name}・Lv.${mine.level.level} ${PET_STAGE_NAMES[mine.level.stage]}` : '領養一隻寵物';
  const note = locked ? LOCKED_TEXT : mine ? petTeaser(status) : '一起做家事，寵物會長大';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}，${note}`} onPress={() => router.push('/pet' as never)} testID="today-pet"
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.xl, borderWidth: 1, borderColor: t.c.border, overflow: 'hidden' }}>
      {locked ? null : (
        <PetSceneImage id={mine?.id ?? 'new'} parts={mine?.parts ?? DEFAULT_PET_PARTS} scene={mine?.scene ?? DEFAULT_PET_SCENE} look={petLook(status)} stage={mine?.level.stage ?? 0} time={petTimeOfDay(mine?.scene ?? DEFAULT_PET_SCENE)} height={84} />
      )}
      <View style={{ flex: 1, gap: 2, paddingVertical: t.space[3], paddingRight: t.space[3], paddingLeft: locked ? t.space[3] : 0 }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{title}</Text>
        <Text style={[t.type.caption, { color: t.c.ink2 }]} numberOfLines={2}>{note}</Text>
      </View>
    </Pressable>
  );
}
