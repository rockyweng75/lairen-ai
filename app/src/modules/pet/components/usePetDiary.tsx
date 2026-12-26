import type { PetParts } from '@home/shared';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, View } from 'react-native';
import { BottomSheet, Button, useToast } from '../../../components';
import { expoLocator } from '../../../data/gps';
import type { PetLook } from './PetCard';
import { PetDiaryCard, type PetDiaryCardData } from './PetDiary';
import { addPlace, loadPlaces, petDiaryDay, placeFromPoint, savePlaces } from './places';

/**
 * 散步日記卡（issue 202，issue 284 改由寵物頁「回家」時顯示）：
 * 已有位置權限才定位（不另外詢問）；定位不到就沿用今天記下的地點，再不行只顯示時間與數字。
 */
export function usePetDiary(today: string) {
  const toast = useToast();
  const [diary, setDiary] = useState<PetDiaryCardData | null>(null);
  const shot = useRef<ComponentRef<typeof View>>(null);
  const [saving, setSaving] = useState(false);

  const open = async (w: { steps: number; minutes: number; balls: number; distance?: string }) => {
    let at: { county: string; district: string } | null = null;
    try {
      if ((await expoLocator.permission()) === 'granted') {
        const pt = await Promise.race([expoLocator.current(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 6_000))]);
        at = placeFromPoint(pt, today);
      }
    } catch { /* 定位失敗：改用今天記下的地點 */ }
    const prev = await loadPlaces();
    at ??= prev.find((x) => x.date === today) ?? null;
    let list = prev;
    if (at) {
      list = addPlace(prev, { date: today, county: at.county, district: at.district, ...(w.steps ? { steps: w.steps } : {}), ...(w.minutes ? { minutes: w.minutes } : {}), ...(w.balls ? { balls: w.balls } : {}) });
      void savePlaces(list);
    }
    const day = at ? petDiaryDay(list, today) : null;
    setDiary({ date: today, place: at ? `${at.county}${at.district}` : '', steps: w.steps, minutes: w.minutes, balls: w.balls, ...(w.distance ? { distance: w.distance } : {}), stickers: day?.stickers ?? [] });
  };

  const save = async () => {
    if (Platform.OS === 'web') { toast.show({ message: '網頁版無法存到相簿；請在手機上使用' }); return; }
    setSaving(true);
    try {
      const [{ captureRef }, ML] = await Promise.all([import('react-native-view-shot'), import('expo-media-library')]);
      const uri = await captureRef(shot, { format: 'png', result: 'tmpfile' });
      const p = await ML.requestPermissionsAsync(true);
      if (!p.granted) { toast.show({ message: '沒有相簿權限，無法儲存' }); return; }
      await ML.saveToLibraryAsync(uri);
      setDiary(null);
      toast.show({ message: '已存到相簿' });
    } catch {
      toast.show({ message: '儲存失敗，請再試一次' });
    } finally {
      setSaving(false);
    }
  };

  const sheet = (pet: { name: string; parts: PetParts; look: PetLook; stage: number }) => (
    <BottomSheet visible={!!diary} onClose={() => setDiary(null)} title="散步日記" testID="pet-walk-diary"
      footer={<Button label="存成圖片" icon="camera" onPress={save} loading={saving} block testID="pet-walk-diary-save" />}>
      {diary ? <PetDiaryCard ref={shot} data={diary} petName={pet.name} parts={pet.parts} look={pet.look} stage={pet.stage} /> : null}
    </BottomSheet>
  );

  return { open, sheet };
}
