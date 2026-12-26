import {
  DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, petStageMove, type PetStagePlace, PET_FURN_USES, PET_PROPS, petFurnUsable, PET_HABIT_MOTIONS, PET_MOTIONS, PET_RESCUE_HOURS, normalizePet, petCareOutcome, petDays, petRhythm, petFavoriteFood, petLook, petVitalsLook, PET_FACE_LABEL, petFaceOf, petMilestoneOn, petMilestones, petNagPick, petNagText, petTimeline, petRoutine, petFestivalOn, petFestivalParts, petGameBest, petGameCare, PET_GAMES, petCollection, PET_A11Y_MOTION, petCareA11y, petReactA11y, petStageLabel, petNagMarkSeen, petNagSeenToday, type PetNagSeen, petCloseMember, petPersona, petPersonaInfo,
  type PetBall, type PetCareEffect, type PetCareKind, type PetFood
} from '@home/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet, Button, Card, EmptyState, useToast } from '../../../components';
import { Icon } from '../../../components/Icon';
import { petMutations } from '../mutations';
import { familyPetStatus, memberPetLevel, petCares, petNagCandidates, petMemorials, petViews, petVitalsOf } from '../data';
import { memberNames } from '../../plans/meals';
import { prefsOf } from '../../../data/notifications';
import { PetDiaryList } from '../components/PetDiary';
import { PetTimelineCard } from '../components/PetTimeline';
import { loadPlaces, petDiary, placeCount, type PetPlace } from '../components/places';
import { PetCollectionSheet } from '../components/PetCollectionSheet';
import { PetWalkSettings } from '../components/PetWalkSettings';
import { usePetDiary } from '../components/usePetDiary';
import { usePetWalk } from '../components/usePetWalk';
import { isModuleOn } from '../../../data/modules';
import { onPetReact, takePetReacts, type PetReactEvent } from '../../../data/petReact';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { useModuleLocks } from '../../../features/AppLock';
import { PetThumb, type PetLook } from '../components/PetCard';
import { PetCustomizeSheet, type PetDraft } from '../components/PetCustomizeSheet';
import { PetActionBar, type PetExtra } from '../components/PetActionBar';
import { PetFold } from '../components/PetFold';
import { careDone, careReaction, careStart, type PendingCare } from '../components/careReact';
import { petHaptic } from '../components/haptics';
import { PetStage } from '../components/PetStage';
import { usePetScene } from '../components/weather';
import { DEFAULT_PET_PREFS, loadPetPrefs, markPetLevel, savePetPrefs, seenPetLevel, takePetMilestone, takePetMorning, type PetPrefs, loadPetNagSeen, savePetNagSeen } from '../components/prefs';
import type { PetGameKind, PetInteractKind, PetStageEvent, PetStageHandle } from '../components/stage';
import { ThemeProvider, useTheme } from '../../../theme';
import { petColors } from '../../../theme/tokens';


/**
 * 電子寵物（issue 147）：每人一隻，有生理需求（飢餓、清潔、精力、心情），家人都能照顧；狀態只由寵物的行為呈現，寵物不說話。
 * 照顧有效、效果小、沒效果或過量（反效果）由照顧紀錄推算；健康歸零先病倒，24 小時沒救回就過世，之後可以重新領養。
 * ?id＝看家人的寵物（可以照顧，不能自訂）。
 */
/** issue 223：寵物頁用寵物模組主色（按鈕、選取狀態） */
export default function PetScreen() {
  return (
    <ThemeProvider module="pet">
      <PetPage />
    </ThemeProvider>
  );
}

function PetPage() {
  const t = useTheme();
  const { width: winW, height: winH } = useWindowDimensions();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const { hidden } = useModuleLocks();
  const status = useMemo(() => familyPetStatus(sync, today, hidden), [sync, today, hidden]);
  const look: PetLook = petLook(status);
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
  // 家人的寵物：各自依生理需求的表情與小圖示
  const otherLooks = useMemo(() => new Map(others.map((p) => { const v = petVitalsOf(sync, p.id, nowIso); return [p.id, v ? petVitalsLook(v) : look]; })), [sync, nowIso, others.map((p) => p.id).join(), look.full, look.mood, look.clean]); // eslint-disable-line react-hooks/exhaustive-deps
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
  // issue 198 領養紀念日（滿月、每 100 天、每週年）；過世的不慶祝
  const milestone = mine && !dead ? petMilestoneOn(mine.adoptedAt, today) : null;
  // issue 201 個性（由寵物 id 固定）與最近 14 天最常照顧的家人
  const persona = mine ? petPersonaInfo(petPersona(mine.id)) : null;
  const closeId = useMemo(() => (mine && !dead ? petCloseMember(petCares(sync, mine.id), nowIso) : null), [sync, mine?.id, dead, nowIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeName = closeId ? (closeId === me?.id ? '你' : memberNames(sync).get(closeId) ?? '') : '';
  // issue 206 作息：自己的勿擾時段＝寵物睡覺時間（不播家事反應、紀念日、提醒動作）；早上第一次打開伸懶腰
  const routine = petRoutine(Date.parse(nowIso), me ? prefsOf(sync, me.id).settings : null);
  const quiet = routine === 'quiet';
  // issue 207 節日裝扮（沒戴配件時暫時戴上；不寫入資料）
  const festival = prefs.festivalOff ? null : petFestivalOn(today);
  const shownParts = useMemo(() => (mine ? petFestivalParts(mine.parts, festival) : null), [mine?.parts, festival]); // eslint-disable-line react-hooks/exhaustive-deps
  // issue 211 螢幕閱讀器：讀出狀態與照顧後的反應；手勢互動改成按一下完成
  const [reader, setReader] = useState(false);
  useEffect(() => {
    // 網頁版一律回報開著，無法判斷：只在手機上切換
    if (Platform.OS === 'web') return;
    AccessibilityInfo.isScreenReaderEnabled?.().then(setReader).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('screenReaderChanged', setReader);
    return () => sub?.remove();
  }, []);
  const announce = (text: string) => { if (reader) AccessibilityInfo.announceForAccessibility?.(text); };
  // issue 208 小遊戲（睡覺、病倒、減少動態時不能玩）
  const [game, setGame] = useState<PetGameKind | null>(null);
  const [friendId, setFriendId] = useState<string | null>(null);
  // issue 197 背景天氣「跟著現在」換成實際天氣、季節跟著月份；寵物自己決定待在室內或戶外（睡覺、雨雪、太熱太冷進屋）
  // 玩遊戲、朋友來玩時先不換空間
  // issue 284 背景散步（只有自己的寵物）：散步中舞台在戶外原地走路，其他互動暫停，只能按「回家」
  const walkDiary = usePetDiary(today);
  const walkOn = !!prefs.bgWalk;
  const pw = usePetWalk({
    enabled: walkOn && !!own && own.id === me?.id, petName: hidden.has('pet') ? null : own?.name ?? null, today,
    onDone: (x) => { void walkDiary.open(x).then(() => loadPlaces().then(setPlaces)); },
  });
  const walking = !!pw.walk && !viewingOther;
  const homeView = usePetScene(mine?.scene ?? DEFAULT_PET_SCENE, { petId: mine?.id, sleeping: quiet || sleeping, freeze: !!game || !!friendId, out: walking });
  // 串門子：朋友來了之後可以一起去朋友家（舞台換成對方的家，室內戶外由對方的寵物決定；只在這台裝置，不存）
  const [atFriend, setAtFriend] = useState(false);
  const friendPet = friendId ? others.find((p) => p.id === friendId) ?? null : null;
  const friendView = usePetScene(friendPet?.scene ?? DEFAULT_PET_SCENE, { petId: friendPet?.id, freeze: !!game });
  const view = atFriend && friendPet ? friendView : homeView;
  const lastSpace = useRef<PetStagePlace | null>(null);
  const startGame = (k: PetGameKind) => { setSleeping(false); setGame(k); stage.current?.send({ type: 'game', kind: k }); };
  // issue 204 寵物提醒家事：快過期、該補貨；同一件事一天只提一次（點了或關掉就不再提）
  const [nagSeen, setNagSeen] = useState<PetNagSeen | null | undefined>(undefined);
  useEffect(() => { void loadPetNagSeen().then(setNagSeen); }, []);
  const nag = useMemo(() => (mine && !viewingOther && !dead && !down && nagSeen !== undefined ? petNagPick(petNagCandidates(sync, today, hidden), petNagSeenToday(nagSeen, today)) : null),
    [sync, today, hidden, mine?.id, viewingOther, dead, down, nagSeen]); // eslint-disable-line react-hooks/exhaustive-deps
  const dismissNag = (open: boolean) => {
    if (!nag) return;
    const next = petNagMarkSeen(nagSeen, today, nag.key);
    setNagSeen(next);
    void savePetNagSeen(next);
    if (open) router.push(`/item/${nag.itemId}` as never);
  };
  const nagPlayed = useRef('');
  useEffect(() => {
    if (!ready || !nag || quiet || nagPlayed.current === nag.key) return;
    nagPlayed.current = nag.key;
    const id = setTimeout(() => stage.current?.send({ type: 'react', kind: nag.kind === 'expiry' ? 'discard' : 'care' }), 1200);
    return () => clearTimeout(id);
  }, [ready, nag?.key, quiet]); // eslint-disable-line react-hooks/exhaustive-deps
  // issue 205 照顧時間軸（看家人的寵物也能看）
  const timeline = useMemo(() => (mine ? petTimeline(petCares(sync, mine.id), nowIso) : []), [sync, mine?.id, nowIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayCares = timeline[0]?.date === today ? timeline[0].rows.length : 0;
  const nameOf = (id: string | null) => (id && id === me?.id ? '你' : (id && memberNames(sync).get(id)) || '家人');
  // issue 202 散步日記（只在這台裝置）；從帶出門回來時重新讀
  const [places, setPlaces] = useState<PetPlace[]>([]);
  useFocusEffect(useCallback(() => { void loadPlaces().then(setPlaces); }, []));
  const diary = useMemo(() => petDiary(places), [places]);
  // issue 209 收集冊（自己的寵物；全部由現有資料推算）
  const [collecting, setCollecting] = useState(false);
  const [furnPick, setFurnPick] = useState(false);
  const collection = useMemo(() => (own && !dead ? petCollection({ habit: own.parts.habit, level: own.level.level, adoptedAt: own.adoptedAt, today, districts: placeCount(places), bestDaySteps: Math.max(0, ...diary.flatMap((m) => m.days.map((d) => d.steps))) }) : null), [own, dead, today, places, diary]);
  const milestoneList = useMemo(() => (mine && !dead ? petMilestones(mine.adoptedAt, today) : []), [mine?.adoptedAt, dead, today]); // eslint-disable-line react-hooks/exhaustive-deps

  // 只有寵物頁可以轉成橫向（App 其他畫面維持直向）；離開時鎖回直向。網頁版不處理
  useFocusEffect(useCallback(() => {
    if (Platform.OS === 'web') return undefined;
    void ScreenOrientation.unlockAsync().catch(() => {});
    return () => { void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {}); };
  }, []));
  useEffect(() => { void loadPetPrefs().then((p) => { setPrefs(p); setPrefsLoaded(true); }); }, []);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled?.().then(setReduced).catch(() => {}); }, []);
  useEffect(() => { setFood(favorite); }, [favorite]);
  // 病倒時躺著
  useEffect(() => { if (ready && down) { setSleeping(true); stage.current?.send({ type: 'sleep', on: true }); } }, [ready, down]);
  useEffect(() => {
    if (!ready) return;
    if (walking) { setSleeping(false); stage.current?.send({ type: 'cancel', now: true }); }
    stage.current?.send({ type: 'stroll', on: walking });
  }, [ready, walking]);

  // 外型、背景、狀態變了 → 更新舞台（不重新載入）
  useEffect(() => {
    if (!ready || !mine) return;
    // 換了室內／戶外：舞台播走出去、走進來（同一隻寵物才播；換看別人的寵物直接換）
    // 去朋友家或回家也播走出去、走進來
    const place = { pet: mine.id, where: atFriend && friendPet ? friendPet.id : 'home', space: view.space };
    const goLine = petStageMove(lastSpace.current, place, view.why, friendPet?.name);
    const goHome = !!goLine && lastSpace.current?.where !== place.where;
    lastSpace.current = place;
    stage.current?.send({ type: 'update', parts: shownParts!, scene: view.scene, look: petLookNow, stage: mine.level.stage, habits: PET_HABIT_MOTIONS[mine.parts.habit], favorite, weatherMoods: view.moods, anniv: !!milestone, routine, festival, ...(goLine ? { go: true, goLine, goHome } : {}) });
  }, [ready, shownParts, festival, view.scene, atFriend, view.moods.join(), !!milestone, routine, petLookNow.full, petLookNow.mood, petLookNow.clean, petLookNow.face, mine?.level.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // 升級慶祝：比上次在這台裝置看到的等級高才播一次
  useEffect(() => {
    if (!ready || !mine) return;
    const { level, stage: st } = mine.level;
    void seenPetLevel(mine.id).then((seen) => {
      if (seen != null && level > seen) {
        const prevStage = seen >= 6 ? 2 : seen >= 3 ? 1 : 0;
        stage.current?.send(st !== prevStage ? { type: 'celebrate', kind: 'evolve', stage: st, from: prevStage } : { type: 'celebrate', kind: 'level' });
      }
      if (seen !== level) void markPetLevel(mine.id, level);
    });
  }, [ready, mine?.id, mine?.level.level]); // eslint-disable-line react-hooks/exhaustive-deps

  // issue 198 紀念日：當天第一次打開播慶祝（每台裝置一次；病倒時不播）
  useEffect(() => {
    if (!ready || !mine || !milestone || down || quiet) return;
    void takePetMilestone(mine.id, milestone.date).then((first) => {
      if (!first) return;
      stage.current?.send({ type: 'celebrate', kind: 'anniv' });
      showHint(`今天是${mine.name}${milestone.label}！`);
    });
  }, [ready, mine?.id, milestone?.date, down, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !mine || viewingOther || dead || down || routine !== 'morning') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void takePetMorning(today).then((first) => {
      if (!first) return;
      stage.current?.send({ type: 'motion', name: 'stretch' });
      timer = setTimeout(() => stage.current?.send({ type: 'motion', name: 'yawn' }), 1900);
    });
    return () => clearTimeout(timer);
  }, [ready, mine?.id, viewingOther, dead, down, routine, today]); // eslint-disable-line react-hooks/exhaustive-deps

  // issue 200 串門子：選一隻家人的寵物來玩（過世、病倒的不能；只在這台裝置播放，不算照顧）
  const [friendPick, setFriendPick] = useState(false);
  const friendable = useMemo(() => others.filter((p) => { const v = petVitalsOf(sync, p.id, nowIso); return v?.phase !== 'dead' && v?.phase !== 'down'; }), [others.map((p) => p.id).join(), sync, nowIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const callFriend = (id: string) => {
    const f = others.find((p) => p.id === id);
    setFriendPick(false);
    if (!f) return;
    setFriendId(id);
    stage.current?.send({ type: 'friend', parts: f.parts, look: otherLooks.get(id) ?? look, stage: f.level.stage, name: f.name });
  };
  const sendFriendHome = () => { setFriendId(null); setAtFriend(false); stage.current?.send({ type: 'friend', off: true }); };
  const toggleVisit = () => { const go = !atFriend; setAtFriend(go); announce(go ? `一起去${friendPet?.name ?? '朋友'}家` : '回到自己家'); };
  // 換看別隻、自己的病倒或過世時送回家
  useEffect(() => { if (friendId && (viewingOther || dead || down || !friendable.some((p) => p.id === friendId))) sendFriendHome(); }, [viewingOther, dead, down, friendable.map((p) => p.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // issue 199 家事的即時反應：自己的寵物才播；打開時補播累積的（最多 3 件，間隔 2.6 秒），開著時收到就播；模組停用或上鎖的不播
  useEffect(() => {
    if (!ready || !mine || viewingOther || dead || down || quiet) return;
    const ok = (e: PetReactEvent) => isModuleOn(sync, e.module) && !hidden.has(e.module);
    const play = (e: PetReactEvent) => { stage.current?.send({ type: 'react', kind: e.kind }); announce(petReactA11y(mine.name, e.kind)); };
    const timers = takePetReacts().filter(ok).map((e, i) => setTimeout(() => play(e), 800 + i * 2600));
    const off = onPetReact((e) => { if (ok(e)) play(e); }, true);
    return () => { off(); timers.forEach(clearTimeout); };
  }, [ready, mine?.id, viewingOther, dead, down, hidden, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  // 手指互動（issue 156）：進行中的互動、按鈕按下時記下的照顧（完成才寫入）、手指按住時暫停外層捲動、操作提示
  const [busy, setBusy] = useState<PetInteractKind | null>(null);
  const [grab, setGrab] = useState(false);
  const [hint, setHint] = useState('');
  const pending = useRef<PendingCare | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showHint = (text: string) => { setHint(text); if (hintTimer.current) clearTimeout(hintTimer.current); hintTimer.current = setTimeout(() => setHint(''), 3000); };
  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current); }, []);
  const onEventRef = useRef<(e: PetStageEvent) => void>(() => {});
  const onEvent = useCallback((e: PetStageEvent) => onEventRef.current(e), []);
  onEventRef.current = (e: PetStageEvent) => {
    if (e.type === 'ready') setReady(true);
    else if (e.type === 'sleep') setSleeping(e.on);
    else if (e.type === 'busy') { setBusy(e.kind); if (!e.kind) { pending.current = null; setHint(''); } }
    else if (e.type === 'grab') setGrab(e.on);
    else if (e.type === 'hint') showHint(e.text);
    else if (e.type === 'game') {
      // issue 208 小遊戲玩完：算一次玩的照顧（效果遞減），接零食記最高分（只存在裝置）
      setGame(null);
      const c = petGameCare(e);
      if (c) record(c);
      if (e.kind === 'catch') { const b = petGameBest(prefs.catchBest, e); if (b.record) { setPref({ ...prefs, catchBest: b.best }); setTimeout(() => showHint(`新紀錄！接到 ${b.best} 個`), 1600); } }
    }
    else if (e.type === 'haptic') petHaptic(e.kind);
    else if (e.type === 'interacted') {
      // 完成才記照顧；直接在舞台上摸、搔癢也算，沒效果或過量時補播反應
      const { care: c, fromStage } = careDone(e.kind, pending.current);
      pending.current = null;
      const effect = record(c.kind, c);
      if (mine) announce(petCareA11y(mine.name, c.kind, effect));
      // 最親近的家人摸牠時，翻肚撒嬌
      if (e.kind === 'pat' && me && me.id === closeId && (effect === 'good' || effect === 'weak')) setTimeout(() => stage.current?.send({ type: 'snuggle' }), 600);
      if (fromStage && mine && effect !== 'none' && effect !== 'overdo') return;
      if (fromStage && mine) stage.current?.send(careReaction(c.kind, effect, mine.parts.habit, food, ball));
    }
  };

  const setPref = (p: PetPrefs) => { setPrefs(p); void savePetPrefs(p); };
  /** 這次照顧的效果（有效、效果小、沒效果、過量）；還不寫入 */
  const outcome = (kind: PetCareKind, f: PetFood): { at: string; next: { at: string; kind: PetCareKind; food?: PetFood }; effect: PetCareEffect } | null => {
    if (!mine || !vitals || !me) return null;
    const at = new Date().toISOString();
    const next = { at, kind, ...(kind === 'feed' ? { food: f } : {}) };
    return { at, next, effect: petCareOutcome(mine.adoptedAt, vitals.cares, next, favorite, petRhythm(mine.id)) };
  };
  /** 寫入一筆照顧紀錄（不跳提示列） */
  const record = (kind: PetCareKind, o: { food?: PetFood } = {}): PetCareEffect => {
    const r = outcome(kind, o.food ?? food);
    if (!r || !mine || !me) return 'none';
    const m = petMutations.carePet(sync, me.id, mine.id, r.next, { full: status.full, mood: status.mood, clean: status.clean }, r.at);
    if (typeof m !== 'string') mutate(m);
    setNowIso(r.at);
    return r.effect;
  };
  /** 照顧：先算效果；有效就進入手指互動（完成才記），沒效果、過量或睡覺直接播反應並記一筆 */
  const care = (kind: PetCareKind, o: { food?: PetFood; ball?: PetBall } = {}) => {
    const f = o.food ?? food, b = o.ball ?? ball;
    const r = outcome(kind, f);
    if (!r || !mine) return;
    // 互動中改按別的：直接結束目前的（沒完成不記），換成新的
    if (busy) { pending.current = null; stage.current?.send({ type: 'cancel', now: true }); }
    const { cmd, pending: p } = careStart(kind, r.effect, mine.parts.habit, f, b);
    if (reader && p) {
      // 螢幕閱讀器開著：不用手勢，按一下就完成
      record(kind, { food: f });
      setSleeping(false);
      stage.current?.send({ type: 'motion', name: PET_A11Y_MOTION[kind] });
      announce(petCareA11y(mine.name, kind, r.effect));
      return;
    }
    pending.current = p;
    if (!p) { record(kind, { food: f }); announce(petCareA11y(mine.name, kind, r.effect)); }
    if (cmd.type === 'sleep') setSleeping(true);
    else if (kind !== 'sleep') setSleeping(false);
    stage.current?.send(cmd);
  };
  const busyKey = busy === 'feed' ? `food-${pending.current?.food ?? food}` : busy === 'ball' ? `ball-${pending.current?.ball ?? ball}` : busy;
  // 第一次打開自己的寵物：白點示範一次摸頭
  useEffect(() => {
    if (!ready || !prefsLoaded || prefs.demo || !mine || viewingOther || dead || down || reduced) return;
    const id = setTimeout(() => { stage.current?.send({ type: 'tutorial', kind: 'pat' }); showHint('跟著白點：在頭上來回摸'); setPref({ ...prefs, demo: true }); }, 1200);
    return () => clearTimeout(id);
  }, [ready, prefsLoaded, mine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 用小窩點數兌換擺設（可復原） */
  const buy = (prop: string): string | null => {
    if (!me || !own) return '先領養寵物';
    const prevOwned = { ...own.owned } as Record<string, number>;
    const m = petMutations.buyPetProp(sync, me.id, prop, myLevel, today);
    if (typeof m === 'string') return m;
    mutate(m);
    toast.show({ message: `已${m.label}`, onUndo: async () => mutate(petMutations.undoBuy(me.id, prevOwned)) });
    return null;
  };
  const save = (d: PetDraft): string | null => {
    if (!me) return '請先加入家庭';
    const prev = own ? { name: own.name, parts: own.parts, scene: own.scene, adoptedAt: own.adoptedAt, owned: Object.keys(own.owned).length ? (own.owned as Record<string, number>) : null } : null;
    const m = petMutations.savePet(sync, me.id, d, myLevel);
    if (typeof m === 'string') return m === '沒有變更' ? (setEditing(false), null) : m;
    mutate(m);
    setEditing(false);
    const memorialId = m.ids?.memorialId;
    toast.show({ message: !prev || memorialId ? `已領養「${d.name.trim()}」` : `已${m.label}`, onUndo: async () => mutate(petMutations.undoPet(me.id, prev, memorialId)) });
    return null;
  };

  const adopting = !own || (!viewingOther && dead);
  const draft: PetDraft = own && !adopting ? { name: own.name, parts: own.parts, scene: own.scene } : { name: '', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE };
  const leftHours = down && vitals?.downAt ? Math.max(1, Math.ceil(PET_RESCUE_HOURS - (Date.parse(nowIso) - Date.parse(vitals.downAt)) / 3600000)) : 0;
  const live = !!mine && !dead;
  const header = <BackHeader title={mine ? (viewingOther ? `${mine.memberName}的${mine.name}` : mine.name) : '電子寵物'}
    subtitle={live && persona ? `個性：${persona[1]}${closeName ? `・最常陪牠的是${closeName}` : ''}` : undefined} subtitleTestID="pet-persona" actions={mine && !viewingOther && !dead ? [{ icon: 'customize', label: '換配件', onPress: () => setEditing(true) }] : undefined} />;
  // 遊戲分頁：小遊戲（睡覺、病倒、減少動態時不能玩）、找朋友、收集冊
  const friendName = others.find((p) => p.id === friendId)?.name ?? '朋友';
  const furnHere = petFurnUsable(view.scene.props);
  const useFurn = (k: string) => { setFurnPick(false); setSleeping(false); stage.current?.send({ type: 'furn', k }); };
  const extras: PetExtra[] = [
    ...(!reduced && !down ? (game
      ? [{ key: 'game-off', label: '結束遊戲', active: true, onPress: () => stage.current?.send({ type: 'game', off: true }) }]
      : PET_GAMES.map(([k, n]) => ({ key: `game-${k}`, label: n, disabled: sleeping || !!busy, onPress: () => startGame(k) }))) : []),
    ...(!viewingOther && !dead && !down && friendable.length ? [friendId
      ? { key: 'friend-off', label: atFriend ? `跟${friendName}道別` : `送${friendName}回家`, active: true, onPress: sendFriendHome }
      : { key: 'friend', label: '找朋友來玩', onPress: () => setFriendPick(true) }] : []),
    ...(!viewingOther && !dead && !down && friendId && !game ? [{ key: 'visit', label: atFriend ? '回自己家' : `去${friendName}家`, active: atFriend, onPress: toggleVisit }] : []),
    // 傢俱專屬動作：點舞台上的傢俱以外，也可以從清單選（螢幕閱讀器可用）
    ...(!viewingOther && !dead && !down && !game && furnHere.length ? [{ key: 'furn', label: '玩傢俱', disabled: !!busy, onPress: () => setFurnPick(true) }] : []),
    ...(!viewingOther && collection ? [{ key: 'collection', label: '收集冊', onPress: () => setCollecting(true) }] : []),
    ...(!viewingOther && !dead && !down && walkOn && pw.supported && !game && !friendId ? [{ key: 'walk', label: '去散步', disabled: !!busy, onPress: () => void pw.start() }] : []),
  ];
  /*
   * 版面：直向時舞台約佔畫面高度 48%（不加外框），與操作列固定在上方，按了馬上看得到結果；
   * 橫向時舞台在左（高度撐滿，右邊至少留 360 給操作列），右邊捲動操作列與資訊。下方資訊預設收起（PetFold）。
   * 舞台在兩種版面都是同一個位置的子元素，轉向時不重新載入。
   */
  const landscape = live && winW > winH;
  const stageW = Math.round(Math.max(240, Math.min(winW - 360, (winH - t.space[3] * 2) * 1.6)));
  const stageView = !live || !mine ? null : (
                        <View style={[{ borderRadius: t.radius.lg, overflow: 'hidden', backgroundColor: petColors.art.stage }, landscape ? { flex: 1 } : { height: Math.round(Math.max(240, winH * 0.48)) }]}>
              {prefsLoaded ? (
                <PetStage ref={stage} testID="pet-stage" onEvent={onEvent} accessibilityLabel={petStageLabel(mine.name, vitals)}
                  init={{ petId: mine.id, parts: shownParts!, scene: view.scene, weatherMoods: view.moods, anniv: !!milestone, routine, festival, look: petLookNow, stage: mine.level.stage, sound: prefs.sound, skin: prefs.skin, reduced }} />
              ) : null}
              {nag ? (
                <View style={{ position: 'absolute', bottom: t.space[3], left: t.space[3], right: t.space[3], flexDirection: 'row', alignItems: 'center', gap: t.space[2], backgroundColor: t.c.surface, borderRadius: t.radius.lg, paddingLeft: t.space[3], opacity: 0.96 }} testID="pet-nag">
                  <Pressable onPress={() => dismissNag(true)} accessibilityRole="button" accessibilityHint="開啟這個物品" style={{ flex: 1, paddingVertical: t.space[2] }} testID="pet-nag-open">
                    <Text style={[t.type.caption, { color: t.c.ink }]}>{petNagText(nag)}</Text>
                  </Pressable>
                  <Pressable onPress={() => dismissNag(false)} accessibilityRole="button" accessibilityLabel="今天不再提醒" hitSlop={8} style={{ padding: t.space[2] }} testID="pet-nag-close">
                    <Icon name="close" size={16} color={t.c.muted} />
                  </Pressable>
                </View>
              ) : null}
              {hint ? (
                <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: t.space[3], left: t.space[3], right: t.space[3], alignItems: 'center' }} testID="pet-hint">
                  <Text style={[t.type.caption, { color: t.c.ink, backgroundColor: t.c.surface, borderRadius: t.radius.pill, paddingHorizontal: t.space[3], paddingVertical: t.space[1], overflow: 'hidden' }]}>{hint}</Text>
                </View>
              ) : null}
            </View>
  );
  const downBanner = !live || !down ? null : (
              <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.dangerTint }} testID="pet-down">
                <Text style={[t.type.bodyStrong, { color: t.c.danger, flex: 1 }]}>病倒了・還剩 {leftHours} 小時</Text>
              </View>
  );
  const walkBar = (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.lg, backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }} testID="pet-walking">
              <Icon name="walk" size={20} color={t.c.ink2} />
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>散步中・{pw.minutes} 分鐘</Text>
              <Button label="回家" icon="home" onPress={pw.home} testID="pet-walk-home" />
            </View>
  );
  const actionBar = !live || !mine ? null : walking ? walkBar : (
            <PetActionBar favorite={favorite} skin={prefs.skin} sleeping={sleeping} sound={prefs.sound}
              motions={[...PET_HABIT_MOTIONS[mine.parts.habit], ...PET_MOTIONS]}
              busyKey={busyKey} onCancel={() => stage.current?.send({ type: 'cancel' })}
              onDemo={(k) => { setSleeping(false); if (busy) stage.current?.send({ type: 'cancel', now: true }); stage.current?.send({ type: 'tutorial', kind: k }); showHint(k === 'pat' ? '跟著白點：在頭上來回摸' : '跟著白點：在肚子上快速搓'); }}
              onAction={(a) => care(a)}
              onFeed={(f) => { setFood(f); care('feed', { food: f }); }}
              onBall={(b) => { setBall(b); care('ball', { ball: b }); }}
              onMotion={(k) => { if (down) return; setSleeping(false); stage.current?.send({ type: 'motion', name: k }); }}
              onSleep={() => { if (!sleeping) care('sleep'); else if (!down) { setSleeping(false); stage.current?.send({ type: 'sleep', on: false }); } }}
              onSound={(on) => { setPref({ ...prefs, sound: on }); stage.current?.send({ type: 'sound', on }); }}
              onSkin={(i) => { setPref({ ...prefs, skin: i }); stage.current?.send({ type: 'skin', skin: i }); }}
              onCamera={viewingOther ? undefined : () => router.push('/pet-ar' as never)}
              extras={extras} gameOn={!!game} />
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <View style={{ flex: 1, flexDirection: landscape ? 'row' : 'column' }}>
      {live ? (
        <View style={landscape ? { width: stageW, padding: t.space[3], paddingRight: 0 } : { paddingHorizontal: t.space[4], paddingTop: t.space[6], paddingBottom: t.space[2], gap: t.space[2] }}>
          {landscape ? null : header}
          {stageView}
          {landscape ? null : downBanner}
          {landscape ? null : actionBar}
        </View>
      ) : null}
      <ScrollView style={{ flex: 1 }} scrollEnabled={!grab && !busy} contentContainerStyle={{ padding: landscape ? t.space[3] : t.space[4], paddingTop: live && !landscape ? t.space[2] : landscape ? t.space[3] : t.space[6], paddingBottom: 60, gap: t.space[3] }}>
        {live && !landscape ? null : header}
        {landscape ? downBanner : null}
        {landscape ? actionBar : null}
        {mine && dead ? (
          <Card testID="pet-dead">
            <View style={{ alignItems: 'center', opacity: 0.5 }}>
              <PetThumb id="rip" parts={mine.parts} look={{ full: 0, mood: 0, clean: 50, face: 'bored' }} stage={mine.level.stage} size={140} eyes="closed" />
            </View>
            <Text style={[t.type.bodyStrong, { color: t.c.ink, textAlign: 'center' }]}>{mine.name}已經離開了</Text>
            <Text style={[t.type.caption, { color: t.c.muted, textAlign: 'center' }]}>陪伴 {petDays(mine.adoptedAt ?? mine.createdAt, vitals!.diedAt!)} 天</Text>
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
        ) : null}

        <PetFold title="家人的寵物" summary={others.length ? `${others.length} 隻` : '還沒有'} testID="pet-fold-family">
          {others.length ? others.filter((p) => p.id !== viewId).map((p) => (
          <Pressable key={p.id} onPress={() => router.push(`/pet?id=${p.id}` as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[2] }} testID={`pet-family-${p.id}`}
            accessibilityRole="button" accessibilityLabel={`照顧${p.memberName}的${p.name}，${PET_FACE_LABEL[petFaceOf(otherLooks.get(p.id) ?? look)]}`}>
            <PetThumb id={p.id} parts={p.parts} look={otherLooks.get(p.id) ?? look} stage={p.level.stage} size={64} emote />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{p.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{p.memberName}</Text>
            </View>
            <Icon name="forward" size={18} color={t.c.muted} />
          </Pressable>
        )) : <EmptyState text="家人還沒有領養寵物；邀請他們一起來，做家事就會一起長大" icon="family" />}
        </PetFold>
        {mine && !dead ? (
          <PetFold title="照顧紀錄" summary={todayCares ? `今天 ${todayCares} 次` : '今天還沒有人照顧'} testID="pet-fold-timeline">
            <PetTimelineCard bare days={timeline} today={today} nameOf={nameOf} />
          </PetFold>
        ) : null}
        {own && !viewingOther && !dead ? (
          <PetFold title="散步" summary={walking ? '散步中' : walkOn && pw.supported ? '背景散步已開啟' : '背景散步未開啟'} testID="pet-fold-walk">
            <PetWalkSettings on={walkOn} supported={pw.supported} onChange={(v) => { setPref({ ...prefs, bgWalk: v }); toast.show({ message: v ? '已開啟背景散步；按「去散步」出門' : '已關閉背景散步', onUndo: () => setPref({ ...prefs, bgWalk: !v }) }); }} />
          </PetFold>
        ) : null}
        {mine && !viewingOther && diary.length ? (
          <PetFold title="散步日記" summary={`${diary.reduce((n, m) => n + m.days.length, 0)} 天`} testID="pet-fold-diary">
            <PetDiaryList bare months={diary} />
          </PetFold>
        ) : null}
        {memorials.length || (mine && milestoneList.length) ? (
          <PetFold title="紀念冊" summary={memorials.length ? `${memorials.length} 隻離開了` : `${milestoneList.length} 個紀念日`} testID="pet-fold-memorials">
            <View style={{ gap: t.space[2] }} testID="pet-memorials">
            {mine && milestoneList.length ? (
              <View style={{ gap: t.space[1] }} testID="pet-milestones">
                <Text style={[t.type.caption, { color: t.c.ink2 }]}>{mine.name}・陪伴中</Text>
                {milestoneList.map((m) => (
                  <Text key={m.date} style={[t.type.caption, { color: t.c.muted }]} testID={`pet-milestone-${m.date}`}>{m.date}・{m.label}</Text>
                ))}
              </View>
            ) : null}
            {memorials.map((m) => (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: 0.7 }} testID={`pet-memorial-${m.id}`}>
                <PetThumb id={`m${m.id.slice(0, 6)}`} parts={normalizePet(m.parts, undefined).parts} look={{ full: 70, mood: 70, clean: 70 }} stage={0} size={44} />
                <Text style={[t.type.caption, { color: t.c.ink2, flex: 1 }]}>{m.name}・{memberName(m.memberId)}・陪伴 {m.days} 天</Text>
              </View>
            ))}
            </View>
          </PetFold>
        ) : null}
      </ScrollView>
      </View>
      <BottomSheet visible={friendPick} onClose={() => setFriendPick(false)} title="找朋友來玩" testID="pet-friend-sheet">
        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.caption, { color: t.c.muted }]}>家人的寵物會來小窩一起玩（只在這台裝置播放，不算照顧）</Text>
          {friendable.map((p) => (
            <Pressable key={p.id} onPress={() => callFriend(p.id)} accessibilityRole="button" accessibilityLabel={`請${p.memberName}的${p.name}來玩`} testID={`pet-friend-${p.id}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[2] }}>
              <PetThumb id={`f${p.id}`} parts={p.parts} look={otherLooks.get(p.id) ?? look} stage={p.level.stage} size={52} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{p.name}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{p.memberName}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
      <BottomSheet visible={furnPick} onClose={() => setFurnPick(false)} title="玩傢俱" testID="pet-furn-sheet">
        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.caption, { color: t.c.muted }]}>{view.space === 'in' ? '屋裡' : '院子'}的傢俱；選一個，寵物會走過去用（也可以直接點舞台上的傢俱）</Text>
          {furnHere.map((k) => (
            <Pressable key={k} onPress={() => useFurn(k)} accessibilityRole="button" accessibilityLabel={`請${mine?.name ?? '寵物'}去${PET_PROPS.find((o) => o[0] === k)?.[1] ?? k}`} testID={`pet-furn-${k}`}
              style={{ minHeight: t.size.touch, justifyContent: 'center', gap: 2, backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{PET_PROPS.find((o) => o[0] === k)?.[1] ?? k}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{PET_FURN_USES[k]?.line.replace(/^（|）$/g, '')}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
      {own ? walkDiary.sheet({ name: own.name, parts: own.parts, look: petLookNow, stage: own.level.stage }) : null}
      {collection ? <PetCollectionSheet visible={collecting} onClose={() => setCollecting(false)} data={collection} /> : null}
      <PetCustomizeSheet visible={editing} onClose={() => setEditing(false)} shop={own && !adopting && !dead ? { owned: own.owned, points: own.points, onBuy: buy } : undefined} initial={draft} level={myLevel} adopting={adopting} onSave={save} look={adopting || viewingOther ? look : petLookNow} stage={adopting ? 0 : own?.level.stage ?? 0} persona={me ? petPersonaInfo(petPersona(me.id)) : undefined} festival={adopting ? undefined : { on: !prefs.festivalOff, onChange: (v) => setPref({ ...prefs, festivalOff: !v }) }} />
    </SafeAreaView>
  );
}
