import {
  DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, PET_EXP_LABEL, PET_HABIT_MOTIONS, PET_MOTIONS, PET_STAGE_NAMES, petFavoriteFood, petInteractLine, petLook, petMoodLine,
  type PetBall, type PetChoreKind, type PetFood,
} from '@home/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Button, Card, EmptyState, useToast } from '../components';
import { mutations } from '../data/mutations';
import { familyPetStatus, memberPetLevel, petViews, petWalks } from '../data/pet';
import { useSession } from '../data/session';
import { useToday } from '../data/today';
import { useModuleLocks } from '../features/AppLock';
import { PetThumb } from '../features/pet/PetCard';
import { PetCustomizeSheet, type PetDraft } from '../features/pet/PetCustomizeSheet';
import { PetActionBar } from '../features/pet/PetActionBar';
import { PetStage } from '../features/pet/PetStage';
import { loadPlaces, placeCount, type PetPlace } from '../features/pet/places';
import { DEFAULT_PET_PREFS, loadPetPrefs, markPetLevel, savePetPrefs, seenPetLevel, type PetPrefs } from '../features/pet/prefs';
import type { PetStageEvent, PetStageHandle } from '../features/pet/stage';
import { useTheme } from '../theme';
import { petColors } from '../theme/tokens';


/**
 * 電子寵物（issue 147）：每人一隻，狀態反映全家（庫存、本週計劃、待辦），一起做家事得經驗值。
 * 寵物不會死、不推播罪惡感通知；摸頭、餵食等互動只在這台裝置播放，不影響狀態、不同步。
 */
export default function PetScreen() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const { hidden } = useModuleLocks();
  const status = useMemo(() => familyPetStatus(sync, today, hidden), [sync, today, hidden]);
  const look = petLook(status);
  const pets = useMemo(() => petViews(sync, today), [sync, today]);
  const mine = pets.find((p) => p.id === me?.id) ?? null;
  const others = pets.filter((p) => p.id !== me?.id);
  const myLevel = useMemo(() => (mine ? mine.level.level : me ? memberPetLevel(sync, me.id, today) : 1), [mine, me, sync, today]);
  const stage = useRef<PetStageHandle>(null);
  const [prefs, setPrefs] = useState<PetPrefs>(DEFAULT_PET_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [line, setLine] = useState('');
  const [sleeping, setSleeping] = useState(false);
  const [food, setFood] = useState<PetFood>('fish');
  const [ball, setBall] = useState<PetBall>('tennis');
  const [editing, setEditing] = useState(false);
  const [ready, setReady] = useState(false);
  const favorite = mine ? petFavoriteFood(mine.id) : 'fish';
  const [places, setPlaces] = useState<PetPlace[]>([]);
  useFocusEffect(useCallback(() => { void loadPlaces().then(setPlaces); }, []));
  const walks = useMemo(() => (me ? petWalks(sync, 50).filter((w) => w.memberId === me.id).slice(0, 5) : []), [sync, me]);

  useEffect(() => { void loadPetPrefs().then((p) => { setPrefs(p); setPrefsLoaded(true); }); }, []);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled?.().then(setReduced).catch(() => {}); }, []);
  useEffect(() => { setFood(favorite); }, [favorite]);
  useEffect(() => { setLine(petMoodLine(status)); }, [status]);

  // 外型、背景、狀態變了 → 更新舞台（不重新載入）
  useEffect(() => {
    if (!ready || !mine) return;
    stage.current?.send({ type: 'update', parts: mine.parts, scene: mine.scene, look, stage: mine.level.stage, habits: PET_HABIT_MOTIONS[mine.parts.habit], favorite });
  }, [ready, mine?.parts, mine?.scene, look.full, look.mood, look.clean, mine?.level.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // 升級慶祝：比上次在這台裝置看到的等級高才播一次
  useEffect(() => {
    if (!ready || !mine) return;
    const { level, stage: st } = mine.level;
    void seenPetLevel(mine.id).then((seen) => {
      if (seen != null && level > seen) {
        const prevStage = seen >= 6 ? 2 : seen >= 3 ? 1 : 0;
        stage.current?.send(st !== prevStage ? { type: 'celebrate', kind: 'evolve', stage: st } : { type: 'celebrate', kind: 'level' });
        setLine(st !== prevStage ? `進化成「${PET_STAGE_NAMES[st]}」了！外型變了，你選的部位都還在。` : `升到 Lv.${level} 了！謝謝大家一起做家事`);
      }
      if (seen !== level) void markPetLevel(mine.id, level);
    });
  }, [ready, mine?.id, mine?.level.level]); // eslint-disable-line react-hooks/exhaustive-deps

  const onEvent = useCallback((e: PetStageEvent) => {
    if (e.type === 'ready') setReady(true);
    else if (e.type === 'say') setLine(e.text);
    else if (e.type === 'sleep') setSleeping(e.on);
  }, []);

  const setPref = (p: PetPrefs) => { setPrefs(p); void savePetPrefs(p); };
  const interact = (kind: 'pat' | 'tickle' | 'five' | 'feed' | 'bath' | 'ball', o: { food?: PetFood; ball?: PetBall } = {}) => {
    const f = o.food ?? food, b = o.ball ?? ball;
    setSleeping(false);
    stage.current?.send({ type: 'interact', kind, food: f, ball: b });
    setLine(petInteractLine(kind, { food: f, favorite: f === favorite, full: status.full }));
  };

  const save = (d: PetDraft): string | null => {
    if (!me) return '請先加入家庭';
    const prev = mine ? { name: mine.name, parts: mine.parts, scene: mine.scene } : null;
    const m = mutations.savePet(sync, me.id, d, myLevel);
    if (typeof m === 'string') return m === '沒有變更' ? (setEditing(false), null) : m;
    mutate(m);
    setEditing(false);
    toast.show({ message: prev ? `已${m.label}` : `已領養「${d.name.trim()}」`, onUndo: async () => mutate(mutations.undoPet(me.id, prev)) });
    return null;
  };

  const draft: PetDraft = mine ? { name: mine.name, parts: mine.parts, scene: mine.scene } : { name: '', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title={mine ? mine.name : '電子寵物'} actions={mine ? [{ icon: 'customize', label: '自訂寵物', onPress: () => setEditing(true) }] : undefined} />
        {!mine ? (
          <Card testID="pet-adopt">
            <View style={{ alignItems: 'center' }}>
              <PetThumb id="adopt" parts={DEFAULT_PET_PARTS} look={look} stage={0} size={160} />
            </View>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>領養一隻自己的寵物</Text>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>寵物的精神反映全家的狀況：庫存充足會吃飽、計劃完成心情好、待辦清空就乾淨。一起做家事，參與的人都會得到經驗值。寵物不會死，最多只是沒精神。</Text>
            <Button label="領養寵物" icon="pet" onPress={() => setEditing(true)} block testID="pet-adopt-open" />
          </Card>
        ) : (
          <>
            <View style={{ borderRadius: t.radius.xl, overflow: 'hidden', aspectRatio: 4 / 3, backgroundColor: petColors.art.stage }}>
              {prefsLoaded ? (
                <PetStage ref={stage} testID="pet-stage" onEvent={onEvent}
                  init={{ petId: mine.id, parts: mine.parts, scene: mine.scene, look, stage: mine.level.stage, sound: prefs.sound, skin: prefs.skin, reduced }} />
              ) : null}
            </View>
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: t.space[2], backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[3] }} testID="pet-say">
              <Text style={[t.type.bodyStrong, { color: t.accent }]}>{mine.name}</Text>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{line}</Text>
            </View>
            <PetActionBar favorite={favorite} skin={prefs.skin} sleeping={sleeping} sound={prefs.sound}
              motions={[...PET_HABIT_MOTIONS[mine.parts.habit], ...PET_MOTIONS]}
              onAction={(a) => interact(a)}
              onFeed={(f) => { setFood(f); interact('feed', { food: f }); }}
              onBall={(b) => { setBall(b); interact('ball', { ball: b }); }}
              onMotion={(k) => { setSleeping(false); stage.current?.send({ type: 'motion', name: k }); }}
              onSleep={() => { const on = !sleeping; setSleeping(on); stage.current?.send({ type: 'sleep', on }); }}
              onSound={(on) => { setPref({ ...prefs, sound: on }); stage.current?.send({ type: 'sound', on }); }}
              onSkin={(i) => { setPref({ ...prefs, skin: i }); stage.current?.send({ type: 'skin', skin: i }); }} />

            <Card testID="pet-level">
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>Lv.{mine.level.level}・{PET_STAGE_NAMES[mine.level.stage]}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{mine.level.into}/{mine.level.need}</Text>
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: t.c.surfaceSubtle, overflow: 'hidden' }}>
                <View style={{ width: `${Math.round((mine.level.into / mine.level.need) * 100)}%`, height: '100%', backgroundColor: t.accent }} />
              </View>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>
                {mine.exp.weekCount ? `這週一起做了 ${mine.exp.weekCount} 件家事：${(Object.entries(mine.exp.week) as Array<[PetChoreKind, number]>).map(([k, n]) => `${PET_EXP_LABEL[k]} ${n}`).join('、')}` : '這週還沒有家事紀錄；完成待辦、整理庫存、記帳都能得到經驗值'}
                {mine.exp.streak > 1 ? `。連續 ${mine.exp.streak} 天，經驗值加成 ${Math.min(mine.exp.streak, 7) * 5}%` : ''}
              </Text>
            </Card>

            <Card testID="pet-outing">
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>帶{mine.name}出門</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>打開相機，{mine.name}會出現在眼前的畫面裡：可以合照、散步記步數（每 1000 步經驗值 +10）、記下去過的地方。</Text>
              <Button label="帶出門" icon="camera" onPress={() => router.push('/pet-ar' as never)} block testID="pet-ar-open" />
              {walks.length ? (
                <View style={{ gap: t.space[1] }}>
                  <Text style={[t.type.label, { color: t.c.ink2 }]}>最近散步</Text>
                  {walks.map((w) => <Text key={w.id} style={[t.type.caption, { color: t.c.ink2 }]} testID={`pet-walk-${w.id}`}>{w.date.slice(5).replace('-', '/')}・{w.steps.toLocaleString('en-US')} 步・{w.minutes} 分鐘</Text>)}
                </View>
              ) : null}
              {places.length ? (
                <View style={{ gap: t.space[1] }} testID="pet-places">
                  <Text style={[t.type.label, { color: t.c.ink2 }]}>出門紀念・去過 {placeCount(places)} 個地方（只存在這台手機）</Text>
                  {places.slice(0, 5).map((p) => <Text key={`${p.date}${p.county}${p.district}`} style={[t.type.caption, { color: t.c.ink2 }]}>{p.date.slice(5).replace('-', '/')}・{p.county}{p.district}{p.steps ? `・${p.steps.toLocaleString('en-US')} 步` : ''}</Text>)}
                </View>
              ) : null}
            </Card>

          </>
        )}

        <Text style={[t.type.label, { color: t.c.ink2 }]}>家人的寵物</Text>
        {others.length ? others.map((p) => (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[2] }} testID={`pet-family-${p.id}`}
            accessible accessibilityLabel={`${p.memberName}的${p.name}，Lv.${p.level.level}${PET_STAGE_NAMES[p.level.stage]}，這週 ${p.exp.weekCount} 件家事`}>
            <PetThumb id={p.id} parts={p.parts} look={look} stage={p.level.stage} size={64} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{p.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{p.memberName}・Lv.{p.level.level} {PET_STAGE_NAMES[p.level.stage]}・這週 {p.exp.weekCount} 件家事</Text>
            </View>
          </View>
        )) : <EmptyState text="家人還沒有領養寵物；邀請他們一起來，做家事就會一起長大" icon="family" />}
      </ScrollView>
      <PetCustomizeSheet visible={editing} onClose={() => setEditing(false)} initial={draft} level={myLevel} adopting={!mine} onSave={save} look={look} stage={mine?.level.stage ?? 0} />
    </SafeAreaView>
  );
}
