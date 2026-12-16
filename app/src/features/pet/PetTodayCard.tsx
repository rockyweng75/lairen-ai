import { DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, petFaceGrade, petFaceOf, petLook, petMilestoneOn, petTeaser, petTimeOfDay, petVitalsLook } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LOCKED_TEXT } from '../../data/moduleLock';
import { familyPetStatus, petViews, petVitalsOf } from '../../data/pet';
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
  const title = locked ? '電子寵物' : mine ? mine.name : '領養一隻寵物';
  // 自己的寵物：依生理狀態的主要表情（圖上有心情小圖示；病倒、過世要明說，其他只說大概的樣子）
  const vitals = useMemo(() => (mine ? petVitalsOf(sync, mine.id, new Date().toISOString()) : null), [sync, mine]);
  const look = vitals ? petVitalsLook(vitals) : petLook(status);
  const note = locked ? LOCKED_TEXT : !mine ? '一起做家事，寵物會長大'
    : vitals?.phase === 'dead' ? `${mine.name}已經離開了` : vitals?.phase === 'down' ? '病倒了，快去照顧！' : vitals?.phase === 'sick' ? '看起來不太舒服，去看看牠。'
    : petMilestoneOn(mine.adoptedAt, today) ? `今天是${mine.name}${petMilestoneOn(mine.adoptedAt, today)!.label}` // issue 198 紀念日
    : petTeaser({ ...status, grade: petFaceGrade(petFaceOf(look)) });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}，${note}`} onPress={() => router.push('/pet' as never)} testID="today-pet"
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.xl, borderWidth: 1, borderColor: t.c.border, overflow: 'hidden' }}>
      {locked ? null : (
        <PetSceneImage id={mine?.id ?? 'new'} parts={mine?.parts ?? DEFAULT_PET_PARTS} scene={mine?.scene ?? DEFAULT_PET_SCENE} look={look} stage={mine?.level.stage ?? 0} time={petTimeOfDay(mine?.scene ?? DEFAULT_PET_SCENE)} height={84} />
      )}
      <View style={{ flex: 1, gap: 2, paddingVertical: t.space[3], paddingRight: t.space[3], paddingLeft: locked ? t.space[3] : 0 }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{title}</Text>
        <Text style={[t.type.caption, { color: t.c.ink2 }]} numberOfLines={2}>{note}</Text>
      </View>
    </Pressable>
  );
}
