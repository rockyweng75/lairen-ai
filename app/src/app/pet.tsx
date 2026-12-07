import {
  DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, PET_EXP_LABEL, PET_HABIT_MOTIONS, PET_MOTIONS, PET_RESCUE_HOURS, PET_STAGE_NAMES, normalizePet, petCareOutcome, petDays, petFavoriteFood, petLook, petVitalsLook,
  type PetBall, type PetCareEffect, type PetCareKind, type PetChoreKind, type PetFood
} from '@home/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Button, Card, EmptyState, useToast } from '../components';
import { Icon } from '../components/Icon';
import { mutations } from '../data/mutations';
import { familyPetStatus, memberPetLevel, petMemorials, petViews, petVitalsOf, petWalks } from '../data/pet';
import { useSession } from '../data/session';
import { useToday } from '../data/today';
import { useModuleLocks } from '../features/AppLock';
import { PetThumb } from '../features/pet/PetCard';
import { PetCustomizeSheet, type PetDraft } from '../features/pet/PetCustomizeSheet';
import { PetActionBar } from '../features/pet/PetActionBar';
import { careReaction } from '../features/pet/careReact';
import { PetStage } from '../features/pet/PetStage';
import { loadPlaces, placeCount, type PetPlace } from '../features/pet/places';
import { DEFAULT_PET_PREFS, loadPetPrefs, markPetLevel, savePetPrefs, seenPetLevel, type PetPrefs } from '../features/pet/prefs';
import type { PetStageEvent, PetStageHandle } from '../features/pet/stage';
import { useTheme } from '../theme';
import { petColors } from '../theme/tokens';


/**
 * 電子寵物（issue 147）：每人一隻，有生理需求（飢餓、清潔、精力、心情），家人都能照顧；狀態只由寵物的行為呈現，寵物不說話。
 * 照顧有效、效果小、沒效果或過量（反效果）由照顧紀錄推算；健康歸零先病倒，24 小時沒救回就過世，之後可以重新領養。
 * ?id＝看家人的寵物（可以照顧，不能自訂）。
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
  const { id: viewId } = useLocalSearchParams<{ id?: string }>();
  const own = pets.find((p) => p.id === me?.id) ?? null;
  const viewingOther = !!viewId && viewId !== me?.id;
  /** 畫面上的這隻（自己的或家人的） */
  const mine = viewingOther ? pets.find((p) => p.id === viewId) ?? null : own;
  const others = pets.filter((p) => p.id !== me?.id);
  // 生理狀態每分鐘重算
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  useEffect(() => { const id = setInterval(() => setNowIso(new Date().toISOString()), 60000); return () => clearInterval(id); }, []);
  const vitals = useMemo(() => (mine ? petVitalsOf(sync, mine.id, nowIso) : null), [sync, mine?.id, nowIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const petLookNow = vitals ? petVitalsLook(vitals) : look;
  const dead = vitals?.phase === 'dead';
  const down = vitals?.phase === 'down';
  const memorials = useMemo(() => petMemorials(sync), [sync]);
  const memberName = (id: string) => pets.find((p) => p.id === id)?.memberName ?? '';
  const myLevel = useMemo(() => (own && !dead ? own.level.level : me ? memberPetLevel(sync, me.id, today) : 1), [own, dead, me, sync, today]);
  const stage = useRef<PetStageHandle>(null);
  const [prefs, setPrefs] = useState<PetPrefs>(DEFAULT_PET_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [reduced, setReduced] = useState(false);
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
  // 病倒時躺著
  useEffect(() => { if (ready && down) { setSleeping(true); stage.current?.send({ type: 'sleep', on: true }); } }, [ready, down]);

  // 外型、背景、狀態變了 → 更新舞台（不重新載入）
  useEffect(() => {
    if (!ready || !mine) return;
    stage.current?.send({ type: 'update', parts: mine.parts, scene: mine.scene, look: petLookNow, stage: mine.level.stage, habits: PET_HABIT_MOTIONS[mine.parts.habit], favorite });
  }, [ready, mine?.parts, mine?.scene, petLookNow.full, petLookNow.mood, petLookNow.clean, mine?.level.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // 升級慶祝：比上次在這台裝置看到的等級高才播一次
  useEffect(() => {
    if (!ready || !mine) return;
    const { level, stage: st } = mine.level;
    void seenPetLevel(mine.id).then((seen) => {
      if (seen != null && level > seen) {
        const prevStage = seen >= 6 ? 2 : seen >= 3 ? 1 : 0;
        stage.current?.send(st !== prevStage ? { type: 'celebrate', kind: 'evolve', stage: st } : { type: 'celebrate', kind: 'level' });
      }
      if (seen !== level) void markPetLevel(mine.id, level);
    });
  }, [ready, mine?.id, mine?.level.level]); // eslint-disable-line react-hooks/exhaustive-deps

  const onEvent = useCallback((e: PetStageEvent) => {
    if (e.type === 'ready') setReady(true);
    else if (e.type === 'sleep') setSleeping(e.on);
  }, []);

  const setPref = (p: PetPrefs) => { setPrefs(p); void savePetPrefs(p); };
  /** 照顧：先算效果（舞台播有效、拒絕或不舒服的樣子），再記一筆照顧紀錄（不跳提示列） */
  const care = (kind: PetCareKind, o: { food?: PetFood; ball?: PetBall } = {}): PetCareEffect => {
    if (!mine || !vitals || !me) return 'none';
    const f = o.food ?? food, b = o.ball ?? ball;
    const at = new Date().toISOString();
    const next = { at, kind, ...(kind === 'feed' ? { food: f } : {}) };
    const effect = petCareOutcome(mine.adoptedAt, vitals.cares, next, favorite);
    const m = mutations.carePet(sync, me.id, mine.id, next, { full: status.full, mood: status.mood, clean: status.clean }, at);
    if (typeof m !== 'string') mutate(m);
    setNowIso(at);
    const msg = careReaction(kind, effect, mine.parts.habit, f, b);
    if (msg.type === 'sleep') setSleeping(true);
    else if (kind !== 'sleep') setSleeping(false);
    stage.current?.send(msg);
    return effect;
  };

  const save = (d: PetDraft): string | null => {
    if (!me) return '請先加入家庭';
    const prev = own ? { name: own.name, parts: own.parts, scene: own.scene, adoptedAt: own.adoptedAt } : null;
    const m = mutations.savePet(sync, me.id, d, myLevel);
    if (typeof m === 'string') return m === '沒有變更' ? (setEditing(false), null) : m;
    mutate(m);
    setEditing(false);
    const memorialId = m.ids?.memorialId;
    toast.show({ message: !prev || memorialId ? `已領養「${d.name.trim()}」` : `已${m.label}`, onUndo: async () => mutate(mutations.undoPet(me.id, prev, memorialId)) });
    return null;
  };

  const adopting = !own || (!viewingOther && dead);
  const draft: PetDraft = own && !adopting ? { name: own.name, parts: own.parts, scene: own.scene } : { name: '', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE };
  const leftHours = down && vitals?.downAt ? Math.max(1, Math.ceil(PET_RESCUE_HOURS - (Date.parse(nowIso) - Date.parse(vitals.downAt)) / 3600000)) : 0;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 60, gap: t.space[3] }}>
        <BackHeader title={mine ? (viewingOther ? `${mine.memberName}的${mine.name}` : mine.name) : '電子寵物'} actions={mine && !viewingOther && !dead ? [{ icon: 'customize', label: '換配件', onPress: () => setEditing(true) }] : undefined} />
        {mine && dead ? (
          <Card testID="pet-dead">
            <View style={{ alignItems: 'center', opacity: 0.5 }}>
              <PetThumb id="rip" parts={mine.parts} look={{ full: 0, mood: 0, clean: 50 }} stage={mine.level.stage} size={140} />
            </View>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, textAlign: 'center' }]}>{mine.name}已經離開了</Text>
            <Text style={[t.type.caption, { color: t.c.muted, textAlign: 'center' }]}>陪伴 {petDays(mine.adoptedAt ?? mine.createdAt, vitals!.diedAt!)} 天・Lv.{mine.level.level}</Text>
            {!viewingOther ? <Button label="領養新寵物" icon="pet" onPress={() => setEditing(true)} block testID="pet-readopt" /> : null}
          </Card>
        ) : !mine ? (
          <Card testID="pet-adopt">
            <View style={{ alignItems: 'center' }}>
              <PetThumb id="adopt" parts={DEFAULT_PET_PARTS} look={look} stage={0} size={160} />
            </View>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>領養一隻自己的寵物</Text>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>寵物會餓、會髒、會累，要靠全家一起照顧；太久沒人照顧會生病，病倒一天沒救回就會離開。一起做家事，參與的人都會得到經驗值。</Text>
            <Button label="領養寵物" icon="pet" onPress={() => setEditing(true)} block testID="pet-adopt-open" />
          </Card>
        ) : (
          <>
            <View style={{ borderRadius: t.radius.xl, overflow: 'hidden', aspectRatio: 4 / 3, backgroundColor: petColors.art.stage }}>
              {prefsLoaded ? (
                <PetStage ref={stage} testID="pet-stage" onEvent={onEvent}
                  init={{ petId: mine.id, parts: mine.parts, scene: mine.scene, look: petLookNow, stage: mine.level.stage, sound: prefs.sound, skin: prefs.skin, reduced }} />
              ) : null}
            </View>
            {down ? (
              <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.dangerTint }} testID="pet-down">
                <Text style={[t.type.bodyStrong, { color: t.c.danger, flex: 1 }]}>病倒了・還剩 {leftHours} 小時</Text>
              </View>
            ) : null}
            <PetActionBar favorite={favorite} skin={prefs.skin} sleeping={sleeping} sound={prefs.sound}
              motions={[...PET_HABIT_MOTIONS[mine.parts.habit], ...PET_MOTIONS]}
              onAction={(a) => care(a)}
              onFeed={(f) => { setFood(f); care('feed', { food: f }); }}
              onBall={(b) => { setBall(b); care('ball', { ball: b }); }}
              onMotion={(k) => { if (down) return; setSleeping(false); stage.current?.send({ type: 'motion', name: k }); }}
              onSleep={() => { if (!sleeping) care('sleep'); else if (!down) { setSleeping(false); stage.current?.send({ type: 'sleep', on: false }); } }}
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

            {viewingOther ? null : <Card testID="pet-outing">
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
            </Card>}
          </>
        )}

        <Text style={[t.type.label, { color: t.c.ink2 }]}>家人的寵物</Text>
        {others.length ? others.filter((p) => p.id !== viewId).map((p) => (
          <Pressable key={p.id} onPress={() => router.push(`/pet?id=${p.id}` as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[2] }} testID={`pet-family-${p.id}`}
            accessibilityRole="button" accessibilityLabel={`照顧${p.memberName}的${p.name}，Lv.${p.level.level}${PET_STAGE_NAMES[p.level.stage]}`}>
            <PetThumb id={p.id} parts={p.parts} look={look} stage={p.level.stage} size={64} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{p.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{p.memberName}・Lv.{p.level.level} {PET_STAGE_NAMES[p.level.stage]}</Text>
            </View>
            <Icon name="forward" size={18} color={t.c.muted} />
          </Pressable>
        )) : <EmptyState text="家人還沒有領養寵物；邀請他們一起來，做家事就會一起長大" icon="family" />}
        {memorials.length ? (
          <View style={{ gap: t.space[2] }} testID="pet-memorials">
            <Text style={[t.type.label, { color: t.c.ink2 }]}>紀念冊</Text>
            {memorials.map((m) => (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: 0.7 }} testID={`pet-memorial-${m.id}`}>
                <PetThumb id={`m${m.id.slice(0, 6)}`} parts={normalizePet(m.parts, undefined).parts} look={{ full: 70, mood: 70, clean: 70 }} stage={0} size={44} />
                <Text style={[t.type.caption, { color: t.c.ink2, flex: 1 }]}>{m.name}・{memberName(m.memberId)}・陪伴 {m.days} 天・Lv.{m.level}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
      <PetCustomizeSheet visible={editing} onClose={() => setEditing(false)} initial={draft} level={myLevel} adopting={adopting} onSave={save} look={look} stage={adopting ? 0 : own?.level.stage ?? 0} />
    </SafeAreaView>
  );
}
