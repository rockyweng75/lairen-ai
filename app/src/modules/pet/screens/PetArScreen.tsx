import { PET_FACE_LABEL, PET_HABIT_MOTIONS, PET_PHOTO_POSES, petPoseEye, petPoseFrameSvg, type PetPhotoPose, petBallSvg, petCareOutcome, petFaceOf, petFavoriteFood, petRhythm, petFrameSvg, petLook, petVitalsLook, petWalkExp, PET_WALK_DAILY_CAP, type PetCareEffect, type PetCareKind } from '@home/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { DeviceMotion, Pedometer } from 'expo-sensors';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Animated, AppState, Image, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { BackHeader, BottomSheet, Button, Chip, EmptyState, Icon, useToast } from '../../../components';
import { expoLocator } from '../../../data/gps';
import { petMutations } from '../mutations';
import { familyPetStatus, petViews, petVitalsOf } from '../data';
import { careDone, careReaction, careStart, type PendingCare } from '../components/careReact';
import { petHaptic } from '../components/haptics';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { useModuleLocks } from '../../../features/AppLock';
import { AR_FETCH_DONE, AR_FETCH_IDLE, AR_PHOTO_EYES, AR_THROW_SEC, AR_LOST_RETURN, AR_WANDER_QUIET, arAnchor, arGroundAnchor, arPetWidth, arShadow, arUpright, arWanderDelay, arWanderTarget, arAngles, arDepthScale, arFetchLeg, arFocal, arFoot, arLost, arOnScreen, arPhotoEye, arRecallFrom, arPhotoRect, arSmoother, arThrowAt, arWalkAt, arWalkPlan, wrapAngle, type ArAngles, type ArLost, type ArPhotoEye } from '../components/ar';
import type { PetLook } from '../components/PetCard';
import { PetStage } from '../components/PetStage';
import { addPlace, loadPlaces, petDiaryDay, placeFromPoint, savePlaces, type PetPlace } from '../components/places';
import { PetDiaryCard, type PetDiaryCardData } from '../components/PetDiary';
import { DEFAULT_PET_PREFS, loadPetPrefs, type PetPrefs } from '../components/prefs';
import type { PetInteractKind, PetStageEvent, PetStageHandle } from '../components/stage';
import { useTheme } from '../../../theme';
import { petColors } from '../../../theme/tokens';

const SIZES: Array<[string, number]> = [['小', 0.55], ['中', 0.8], ['大', 1.05]];
/** 舞台 400×300 裡寵物腳底的位置（比例） */
const FOOT = { x: 0.5, y: 0.85 };
/** 找不到寵物時邊緣箭頭的半徑 */
const LOST_R = 28;
/** 沒有轉動感測時當作手機不動（世界方向＝畫面上的點） */
const ZERO: ArAngles = { yaw: 0, pitch: 0 };

/**
 * 帶寵物出門（issue 147）：相機畫面疊上寵物（不用 ARCore），點畫面放下寵物、轉動手機時寵物留在原地。
 * 可合照存到相簿、記下去過的鄉鎮區（只存這台裝置）、散步記步數換經驗值。
 * 相機畫面不上傳；散步只同步步數與分鐘。
 */
export default function PetArScreen() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { width: winW } = useWindowDimensions();
  const { sync, mutate, me } = useSession();
  const today = useToday();
  const { hidden } = useModuleLocks();
  const status = useMemo(() => familyPetStatus(sync, today, hidden), [sync, today, hidden]);
  const mine = useMemo(() => petViews(sync, today).find((p) => p.id === me?.id) ?? null, [sync, today, me?.id]);
  // 自己這隻的生理狀態與表情（和寵物頁相同；每分鐘重算）
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  useEffect(() => { const id = setInterval(() => setNowIso(new Date().toISOString()), 60000); return () => clearInterval(id); }, []);
  const vitals = useMemo(() => (mine ? petVitalsOf(sync, mine.id, nowIso) : null), [sync, mine?.id, nowIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const look: PetLook = vitals ? petVitalsLook(vitals) : petLook(status);
  const face = petFaceOf(look);
  const down = vitals?.phase === 'down';
  const dead = vitals?.phase === 'dead';
  const [ready, setReady] = useState(false);
  const [perm, requestPerm] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const stage = useRef<PetStageHandle>(null);
  const [prefs, setPrefs] = useState<PetPrefs | null>(null);
  const [reduced, setReduced] = useState(false);
  const [line, setLine] = useState('點畫面空白處把寵物放下；之後點別的地方，牠會走過去');
  const [size, setSize] = useState(1);
  const [cam, setCam] = useState({ w: 0, h: 0 });
  const [motionOn, setMotionOn] = useState(false);

  // 位置：放下時把畫面上的點換成世界方向，之後依手機轉動量做透視投影；離越遠畫越小
  const pos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const angles = useRef<ArAngles | null>(null);
  // world：世界方向；zero＝沒有轉動感測時以手機不動換算（之後有感測就重算）
  const anchor = useRef<{ x: number; y: number; world: ArAngles | null; zero?: boolean } | null>(null);
  const foot = useRef({ x: 0, y: 0 });
  const lostRef = useRef<ArLost | null>(null);
  const lostPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const lostRot = useRef(new Animated.Value(0)).current;
  const [lostWhere, setLostWhere] = useState<string | null>(null);
  const [depth, setDepth] = useState(1);
  const focal = useMemo(() => (cam.w ? arFocal(cam) : 1), [cam]);
  const box = useMemo(() => { const w = arPetWidth(cam.w, SIZES[size][1], depth); return { w, h: w * 0.75 }; }, [cam.w, size, depth]);
  // 腳底影子：位置跟著腳底（Animated），大小與深淺跟著框寬與遠近
  const shadowPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const rollAnim = useRef(new Animated.Value(0)).current;
  const rollDeg = rollAnim.interpolate({ inputRange: [-180, 180], outputRange: ['-180deg', '180deg'] });
  const shadow = useMemo(() => arShadow({ x: 0, y: 0 }, box.w, depth), [box.w, depth]);
  // 畫面上的點 → 世界方向；有轉動感測時限制在地面上（點到天空就站到遠處地面，提示一次）
  const skyHint = useRef(false);
  const toWorld = (p: { x: number; y: number }): ArAngles => {
    if (!angles.current) return arAnchor(p, ZERO, cam, focal);
    const g = arGroundAnchor(p, angles.current, cam, focal);
    if (g.clamped && !skyHint.current) { skyHint.current = true; setLine('牠只能站在地上，已放到遠處的地面'); }
    return g.world;
  };
  const toWorldRef = useRef(toWorld);
  toWorldRef.current = toWorld;

  const place = useCallback(() => {
    if (!cam.w) return;
    if (!anchor.current) anchor.current = { x: cam.w / 2, y: cam.h * 0.82, world: null };
    const a = anchor.current;
    if (a.zero && angles.current) a.world = null;
    if (!a.world) { a.world = toWorldRef.current(a); a.zero = !angles.current; if (angles.current) setDepth(arDepthScale(a.world)); }
    const f = arFoot(a.world, angles.current ?? ZERO, cam, focal);
    foot.current = f;
    // 手機側傾：寵物與影子以腳底為軸轉正（對齊地平線）
    const roll = angles.current?.roll ?? 0;
    const up = arUpright(f, box, roll, FOOT);
    pos.setValue({ x: up.x, y: up.y });
    rollAnim.setValue(up.deg);
    shadowPos.setValue({ x: f.x - shadow.w / 2, y: f.y - shadow.h / 2 });
    // 找不到寵物：畫面邊緣顯示指向牠的箭頭（位置、角度用 Animated，方位文字變了才更新）
    const l = arLost(a.world, angles.current ?? ZERO, cam, focal);
    lostRef.current = l;
    if (l) { lostPos.setValue({ x: l.x - LOST_R, y: l.y - LOST_R }); lostRot.setValue(l.angle); }
    setLostWhere((w) => (l?.where ?? null) === w ? w : l?.where ?? null);
    placeBallRef.current();
  }, [cam, focal, box, shadow.w, shadow.h, pos, shadowPos, rollAnim, lostPos, lostRot]);
  const placeRef = useRef(place);
  const placeBallRef = useRef<() => void>(() => {});
  placeRef.current = place;
  useEffect(() => { place(); }, [place]);

  useEffect(() => { void loadPetPrefs().then(setPrefs).catch(() => setPrefs(DEFAULT_PET_PREFS)); }, []);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled?.().then(setReduced).catch(() => {}); }, []);

  // 手機轉動（只在這個畫面開著、且沒在看合照時訂閱）
  const [photo, setPhoto] = useState<{ uri: string; w: number; h: number; rect: { x: number; y: number; w: number; h: number }; roll: number } | null>(null);
  const photoOpen = !!photo;
  // App 切到背景：關掉相機與轉動感測（省電），回來再開
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  useEffect(() => { const sub = AppState.addEventListener('change', (st) => setAppActive(st === 'active')); return () => sub.remove(); }, []);
  useEffect(() => {
    if (photoOpen || !appActive) return;
    let sub: { remove(): void } | null = null;
    let alive = true;
    const smooth = arSmoother();
    void (async () => {
      try {
        if (!(await DeviceMotion.isAvailableAsync())) return;
        const p = await DeviceMotion.requestPermissionsAsync().catch(() => null);
        if (!alive || (p && !p.granted)) return;
        DeviceMotion.setUpdateInterval(20);
        sub = DeviceMotion.addListener((e) => {
          if (!e.rotation) return;
          angles.current = smooth.next(arAngles(e.rotation), Date.now());
          placeRef.current();
        });
        setMotionOn(true);
      } catch { /* 沒有感測器：寵物固定在畫面上 */ }
    })();
    return () => { alive = false; sub?.remove(); };
  }, [photoOpen, appActive]);

  const onCamLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setCam({ w: width, h: height });
  };
  // issue 174-B：第一次點畫面放下；之後點畫面＝寵物走過去（遠的用跑），畫面外、太遠或減少動態時直接移過去
  const placed = useRef(false);
  const walkAnim = useRef<{ from: ArAngles; to: ArAngles; t0: number; dur: number; raf: number } | null>(null);
  const [target, setTarget] = useState<{ x: number; y: number } | null>(null);
  const stopWalk = () => { if (walkAnim.current) cancelAnimationFrame(walkAnim.current.raf); walkAnim.current = null; setTarget(null); };
  useEffect(() => () => { if (walkAnim.current) cancelAnimationFrame(walkAnim.current.raf); }, []);
  const putDown = (x: number, y: number) => {
    lastTouch.current = Date.now();
    if (fetchRef.current) { throwTo(x, y); return; }
    if (busy) { setLine('先結束互動，再點畫面讓牠走過去'); return; }
    const cur = anchor.current?.world;
    const to = toWorld({ x, y });
    const plan = placed.current && cur && !reduced ? arWalkPlan(cur, to, arOnScreen(foot.current, cam)) : null;
    placed.current = true;
    stopWalk();
    if (!plan || !cur) {
      anchor.current = { x, y, world: null };
      if (!angles.current) setDepth(1);
      placeRef.current();
      stage.current?.send({ type: 'motion', name: 'hop' });
      return;
    }
    setTarget({ x, y });
    walkBetween(cur, to, plan, { x, y });
  };
  /** 走過去的動畫：每格內插世界方向、遠近縮放；到了收掉落點 */
  const walkBetween = (from: ArAngles, to: ArAngles, plan: { dir: 1 | -1; dur: number; run: boolean }, at: { x: number; y: number }, onDone?: () => void) => {
    stage.current?.send({ type: 'walkTo', dir: plan.dir, sec: plan.dur, run: plan.run });
    const a = { from, to, t0: Date.now(), dur: plan.dur * 1000, raf: 0 };
    walkAnim.current = a;
    const step = () => {
      if (walkAnim.current !== a) return;
      const u = Math.min(1, (Date.now() - a.t0) / a.dur);
      const w = arWalkAt(a.from, a.to, u);
      anchor.current = { x: at.x, y: at.y, world: w, zero: !angles.current };
      if (angles.current) { const d = arDepthScale(w); setDepth((p) => (Math.abs(p - d) > 0.02 || u >= 1 ? d : p)); }
      placeRef.current();
      if (u < 1) a.raf = requestAnimationFrame(step); else { walkAnim.current = null; setTarget(null); onDone?.(); }
    };
    a.raf = requestAnimationFrame(step);
  };
  /** 點邊緣箭頭：從那一側跑回畫面中間偏下（減少動態時直接出現） */
  const recall = () => {
    const l = lostRef.current;
    if (!l || !cam.w) return;
    if (busy) stage.current?.send({ type: 'cancel' });
    endFetch();
    stopWalk();
    placed.current = true;
    const now = angles.current ?? ZERO;
    const end = { x: cam.w / 2, y: cam.h * 0.82 };
    const to = toWorld(end);
    if (reduced) { anchor.current = { ...end, world: null }; placeRef.current(); stage.current?.send({ type: 'motion', name: 'hop' }); return; }
    const from = arAnchor(arRecallFrom(l, cam), now, cam, focal);
    walkBetween(from, to, { dir: Math.cos(l.angle) > 0 ? -1 : 1, dur: 1.2, run: true }, end);
    setLine(`${mine?.name ?? '寵物'}跑回來了`);
  };

  // 寵物不說話：舞台的台詞不顯示，這列只放操作提示（手指互動的提示也放這裡）
  const [busy, setBusy] = useState<PetInteractKind | null>(null);
  const pending = useRef<PendingCare | null>(null);
  const onEventRef = useRef<(e: PetStageEvent) => void>(() => {});
  const onEvent = useCallback((e: PetStageEvent) => onEventRef.current(e), []);
  onEventRef.current = (e: PetStageEvent) => {
    if (e.type === 'ready') setReady(true);
    else if (e.type === 'busy') { setBusy(e.kind); if (!e.kind) pending.current = null; }
    else if (e.type === 'hint') setLine(e.text);
    else if (e.type === 'haptic') petHaptic(e.kind);
    else if (e.type === 'interacted') {
      // 完成才記照顧；直接摸頭、搔癢也算，沒效果或過量時補播反應
      const { care: c, fromStage } = careDone(e.kind, pending.current);
      pending.current = null;
      const effect = record(c.kind);
      if (c.kind === 'ball') walkBalls.current++;
      if (fromStage && mine && (effect === 'none' || effect === 'overdo')) stage.current?.send(careReaction(c.kind, effect, mine.parts.habit, petFavoriteFood(mine.id), 'tennis'));
    }
  };
  const outcome = (kind: PetCareKind) => {
    if (!mine || !me) return null;
    const food = petFavoriteFood(mine.id), at = new Date().toISOString();
    const v = petVitalsOf(sync, mine.id, at);
    if (!v || v.phase === 'dead') return null;
    const next = { at, kind, ...(kind === 'feed' ? { food } : {}) };
    return { at, next, food, effect: petCareOutcome(mine.adoptedAt, v.cares, next, food, petRhythm(mine.id)) };
  };
  const record = (kind: PetCareKind): PetCareEffect => {
    const r = outcome(kind);
    if (!r || !mine || !me) return 'none';
    const m = petMutations.carePet(sync, me.id, mine.id, r.next, { full: status.full, mood: status.mood, clean: status.clean }, r.at);
    if (typeof m !== 'string') mutate(m);
    return r.effect;
  };
  /** 出門也算照顧（餵最愛的食物、玩網球）：有效就用手指互動、完成才記；沒效果或過量直接播反應並記 */
  const interact = (kind: 'pat' | 'five' | 'feed' | 'ball') => {
    lastTouch.current = Date.now();
    if (busy === kind) { stage.current?.send({ type: 'cancel' }); return; }
    if (fetching && kind !== 'ball') endFetch();
    const r = outcome(kind);
    if (!r || !mine) return;
    // 互動中改按別的：直接結束目前的（沒完成不記），換成新的
    if (busy) { pending.current = null; stage.current?.send({ type: 'cancel', now: true }); }
    const { cmd, pending: p } = careStart(kind, r.effect, mine.parts.habit, r.food, 'tennis');
    pending.current = p;
    if (!p) record(kind);
    stage.current?.send(cmd);
  };

  // issue 174-C：AR 丟球。點畫面任一處把球丟過去 → 寵物跑去叼起來 → 跑回你面前放下就結束並記照顧；20 秒沒丟也結束
  const ballXml = useMemo(() => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-13 -13 26 26">${petBallSvg('tennis', petColors)}</svg>`, []);
  const fetchRef = useRef<{ phase: 'aim' | 'fly' | 'go' | 'back' | 'rest'; ball: ArAngles | null; recorded: boolean; raf: number; idle: ReturnType<typeof setTimeout> | null } | null>(null);
  const [fetching, setFetching] = useState(false);
  const ballPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const [ballDia, setBallDia] = useState(0);
  const ballBase = cam.w * SIZES[size][1] * 0.06;
  const ballDiaAt = (w: ArAngles) => ballBase * (angles.current ? arDepthScale(w) : 1);
  /** 球的位置：p 是球底（貼地） */
  const showBallAt = (p: { x: number; y: number }, dia: number) => { ballPos.setValue({ x: p.x - dia / 2, y: p.y - dia }); setBallDia((d) => (Math.abs(d - dia) > 0.5 ? dia : d)); };
  placeBallRef.current = () => {
    const f = fetchRef.current;
    if (!f?.ball || (f.phase !== 'go' && f.phase !== 'rest')) return;
    showBallAt(arFoot(f.ball, angles.current ?? ZERO, cam, focal), ballDiaAt(f.ball));
  };
  const armIdle = () => { const f = fetchRef.current; if (!f) return; if (f.idle) clearTimeout(f.idle); f.idle = setTimeout(() => endFetch(), AR_FETCH_IDLE * 1000); };
  const endFetch = () => {
    const f = fetchRef.current;
    if (!f) return;
    cancelAnimationFrame(f.raf);
    if (f.idle) clearTimeout(f.idle);
    fetchRef.current = null;
    setFetching(false);
    setBallDia(0);
    stopWalk();
    stage.current?.send({ type: 'carry', on: false });
    setLine('點畫面空白處，牠會走過去');
  };
  useEffect(() => () => { const f = fetchRef.current; if (f) { cancelAnimationFrame(f.raf); if (f.idle) clearTimeout(f.idle); } }, []);
  /** 按「丟球」：有效（不是沒效果或過量）才進入丟球；否則照舊播反應 */
  const startFetch = () => {
    const r = outcome('ball');
    if (!r || !cam.w) return;
    if (r.effect === 'none' || r.effect === 'overdo') { interact('ball'); return; }
    if (busy) { pending.current = null; stage.current?.send({ type: 'cancel', now: true }); }
    stopWalk();
    fetchRef.current = { phase: 'aim', ball: null, recorded: false, raf: 0, idle: null };
    setFetching(true);
    armIdle();
    setLine('點畫面任一處，把球丟過去');
  };
  const petWorld = () => anchor.current?.world ?? arAnchor(foot.current, angles.current ?? ZERO, cam, focal);
  const throwTo = (x: number, y: number) => {
    const f = fetchRef.current;
    if (!f || (f.phase !== 'aim' && f.phase !== 'rest')) return;
    armIdle();
    placed.current = true;
    const ball = toWorld({ x, y });
    f.ball = ball;
    petHaptic('light');
    // 減少動態：不播飛行與跑步，球直接放回牠面前
    if (reduced) { dropBall(petWorld()); return; }
    f.phase = 'fly';
    const from = { x: cam.w / 2, y: cam.h + ballBase }, t0 = Date.now(), d0 = ballBase * 2;
    const step = () => {
      if (fetchRef.current !== f) return;
      const u = Math.min(1, (Date.now() - t0) / (AR_THROW_SEC * 1000));
      const to = arFoot(ball, angles.current ?? ZERO, cam, focal);
      showBallAt(arThrowAt(from, to, u), d0 + (ballDiaAt(ball) - d0) * u);
      if (u < 1) { f.raf = requestAnimationFrame(step); return; }
      f.phase = 'go';
      const cur = petWorld();
      walkBetween(cur, ball, arFetchLeg(cur, ball), to, pickUp);
    };
    f.raf = requestAnimationFrame(step);
  };
  /** 跑到球那裡：叼起來，跑回你面前（畫面中間偏下） */
  const pickUp = () => {
    const f = fetchRef.current;
    if (!f?.ball) return;
    f.phase = 'back';
    setBallDia(0);
    stage.current?.send({ type: 'carry', on: true });
    const end = { x: cam.w / 2, y: cam.h * 0.82 }, home = toWorld(end);
    walkBetween(f.ball, home, arFetchLeg(f.ball, home), end, () => dropBall(home));
  };
  /** 放下球（在牠右前方一點）並記照顧，一下子後結束這輪丟球 */
  const dropBall = (at: ArAngles) => {
    const f = fetchRef.current;
    if (!f) return;
    stage.current?.send({ type: 'carry', on: false });
    f.ball = { yaw: wrapAngle(at.yaw + 0.1), pitch: at.pitch - 0.03 };
    f.phase = 'rest';
    placeBallRef.current();
    walkBalls.current++;
    if (!f.recorded) { f.recorded = true; record('ball'); petHaptic('success'); }
    stage.current?.send({ type: 'motion', name: 'wag' });
    // 做完（叼回來）就自己結束，不用再按「結束」
    setLine('叼回來了！');
    if (f.idle) clearTimeout(f.idle);
    f.idle = setTimeout(() => endFetch(), AR_FETCH_DONE * 1000);
  };

  // 外型、狀態變了 → 更新舞台（不重新載入）；病倒時躺著
  useEffect(() => {
    if (!ready || !mine) return;
    stage.current?.send({ type: 'update', parts: mine.parts, look, stage: mine.level.stage, habits: PET_HABIT_MOTIONS[mine.parts.habit], favorite: petFavoriteFood(mine.id) });
  }, [ready, mine?.parts, look.full, look.mood, look.clean, look.face, mine?.level.stage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) stage.current?.send({ type: 'sleep', on: !!down }); }, [ready, down]);

  // ── 散步 ──
  const [walk, setWalk] = useState<{ start: number } | null>(null);
  const [steps, setSteps] = useState(0);
  const [now, setNow] = useState(Date.now());
  const stepSub = useRef<{ remove(): void } | null>(null);
  /** issue 202 這趟散步撿了幾次球（日記卡用） */
  const walkBalls = useRef(0);
  const minutes = walk ? Math.floor((now - walk.start) / 60_000) : 0;
  useEffect(() => {
    if (!walk) return;
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, [walk]);
  const startWalk = async () => {
    try {
      if (!(await Pedometer.isAvailableAsync())) { toast.show({ message: '這台裝置不支援計步；可以在手機上使用' }); return; }
      const p = await Pedometer.requestPermissionsAsync();
      if (!p.granted) { toast.show({ message: '沒有「體能活動」權限，無法計步；可到系統設定開啟' }); return; }
      setSteps(0);
      walkBalls.current = 0;
      stepSub.current = Pedometer.watchStepCount((r) => setSteps(r.steps));
      setWalk({ start: Date.now() });
      setNow(Date.now());
      setLine('開始散步：每 1000 步經驗值 +10');
      stage.current?.send({ type: 'motion', name: 'hop' });
    } catch {
      toast.show({ message: '無法開始計步，請稍後再試' });
    }
  };
  const finishWalk = (leaving = false) => {
    if (!walk) return;
    stepSub.current?.remove();
    stepSub.current = null;
    setWalk(null);
    const mins = (Date.now() - walk.start) / 60_000;
    if (mins < 1 || !me) { if (!leaving) toast.show({ message: '散步不到 1 分鐘，這次沒有記錄' }); return; }
    const m = petMutations.recordPetWalk(sync, me.id, { steps, minutes: mins, date: today }, today);
    if (typeof m === 'string') { toast.show({ message: m }); return; }
    mutate(m);
    const exp = petWalkExp(steps);
    toast.show({
      message: `已記錄散步 ${steps.toLocaleString('en-US')} 步${exp ? `，經驗值 +${Math.min(exp, PET_WALK_DAILY_CAP)}` : ''}`,
      onUndo: async () => mutate(petMutations.deletePetWalk(m.ids!.id)),
    });
    if (!leaving) {
      stage.current?.send({ type: 'celebrate', kind: 'level' });
      void openDiary({ steps, minutes: Math.round(mins), balls: walkBalls.current });
    }
  };
  const finishRef = useRef(finishWalk);
  finishRef.current = finishWalk;
  useEffect(() => () => finishRef.current(true), []); // 離開畫面時自動結束並記錄

  // ── 地點紀念 ──
  const [places, setPlaces] = useState<PetPlace[]>([]);
  const [locating, setLocating] = useState(false);
  useEffect(() => { void loadPlaces().then(setPlaces); }, []);
  const rememberHere = async () => {
    setLocating(true);
    try {
      let p = await expoLocator.permission();
      if (p !== 'granted') p = await expoLocator.request();
      if (p !== 'granted') { toast.show({ message: '沒有位置權限，無法記下地點' }); return; }
      const pt = await Promise.race([expoLocator.current(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 10_000))]);
      const prev = places;
      const next = addPlace(prev, placeFromPoint(pt, today, walk ? steps : undefined));
      setPlaces(next);
      void savePlaces(next);
      toast.show({ message: `已記下：${next[0].county}${next[0].district}`, onUndo: async () => { setPlaces(prev); await savePlaces(prev); } });
      setLine(`已記下：${next[0].county}${next[0].district}`);
    } catch {
      toast.show({ message: '定位失敗，請到戶外或稍後再試' });
    } finally {
      setLocating(false);
    }
  };

  // ── 散步日記卡（issue 202）：已有位置權限才定位（不另外詢問）；定位不到就沿用今天記下的地點，再不行只顯示時間與數字 ──
  const [diary, setDiary] = useState<PetDiaryCardData | null>(null);
  const diaryShot = useRef<ComponentRef<typeof View>>(null);
  const openDiary = async (w: { steps: number; minutes: number; balls: number }) => {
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
      setPlaces(list);
      void savePlaces(list);
    }
    const day = at ? petDiaryDay(list, today) : null;
    setDiary({ date: today, place: at ? `${at.county}${at.district}` : '', steps: w.steps, minutes: w.minutes, balls: w.balls, stickers: day?.stickers ?? [] });
  };
  const [savingDiary, setSavingDiary] = useState(false);
  const saveDiary = async () => {
    if (Platform.OS === 'web') { toast.show({ message: '網頁版無法存到相簿；請在手機上使用' }); return; }
    setSavingDiary(true);
    try {
      const [{ captureRef }, ML] = await Promise.all([import('react-native-view-shot'), import('expo-media-library')]);
      const uri = await captureRef(diaryShot, { format: 'png', result: 'tmpfile' });
      const p = await ML.requestPermissionsAsync(true);
      if (!p.granted) { toast.show({ message: '沒有相簿權限，無法儲存' }); return; }
      await ML.saveToLibraryAsync(uri);
      setDiary(null);
      toast.show({ message: '已存到相簿' });
    } catch {
      toast.show({ message: '儲存失敗，請再試一次' });
    } finally {
      setSavingDiary(false);
    }
  };

  // 閒著自己走動、跑出畫面太久自己跑回來（只在有轉動感測、沒在互動、沒開減少動態時）
  const lastTouch = useRef(Date.now());
  const autoRef = useRef({ wander: () => {}, lost: () => {} });
  autoRef.current.wander = () => {
    if (!placed.current || !angles.current || busy || fetchRef.current || walkAnim.current || photo || reduced || down || !appActive || lostRef.current || !cam.w) return;
    if (Date.now() - lastTouch.current < AR_WANDER_QUIET) return;
    const cur = anchor.current?.world;
    if (!cur) return;
    const to = arWanderTarget(cur, Math.random);
    const at = arFoot(to, angles.current, cam, focal);
    if (!arOnScreen(at, cam, -24)) return;
    const plan = arWalkPlan(cur, to, true);
    if (plan) walkBetween(cur, to, { ...plan, run: false }, at);
  };
  autoRef.current.lost = () => {
    if (!lostRef.current || busy || fetchRef.current || walkAnim.current || photo || !appActive || down) return;
    recall();
    setLine(`${mine?.name ?? '寵物'}找不到你，自己跑回來了`);
  };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => { timer = setTimeout(() => { autoRef.current.wander(); loop(); }, arWanderDelay(Math.random) * 1000); };
    loop();
    return () => clearTimeout(timer);
  }, []);
  const lostSince = useRef<number | null>(null);
  useEffect(() => {
    const id = setInterval(() => {
      if (!lostRef.current) { lostSince.current = null; return; }
      lostSince.current ??= Date.now();
      if (Date.now() - lostSince.current >= AR_LOST_RETURN) { lostSince.current = null; autoRef.current.lost(); }
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // ── 合照 ──
  const shot = useRef<ComponentRef<typeof View>>(null);
  const [saving, setSaving] = useState(false);
  const takePhoto = async () => {
    try {
      const pic = await camera.current?.takePictureAsync({ quality: 0.85 });
      if (!pic) return;
      const rect = arPhotoRect({ x: foot.current.x - box.w * FOOT.x, y: foot.current.y - box.h * FOOT.y, w: box.w, h: box.h }, cam, { w: pic.width, h: pic.height });
      // 合照和相機畫面一致：記下側傾角（合照圖本身含腳底影子）
      setPhoto({ uri: pic.uri, w: pic.width, h: pic.height, rect, roll: angles.current?.roll ?? 0 });
    } catch {
      toast.show({ message: '拍照失敗，請再試一次' });
    }
  };
  const savePhoto = async () => {
    if (Platform.OS === 'web') { toast.show({ message: '網頁版無法存到相簿；請在手機上使用' }); return; }
    setSaving(true);
    try {
      const [{ captureRef }, ML] = await Promise.all([import('react-native-view-shot'), import('expo-media-library')]);
      const uri = await captureRef(shot, { format: 'jpg', quality: 0.92, result: 'tmpfile' });
      const p = await ML.requestPermissionsAsync(true);
      if (!p.granted) { toast.show({ message: '沒有相簿權限，無法儲存' }); return; }
      await ML.saveToLibraryAsync(uri);
      setPhoto(null);
      toast.show({ message: '已存到相簿' });
    } catch {
      toast.show({ message: '儲存失敗，請再試一次' });
    } finally {
      setSaving(false);
    }
  };
  const [eye, setEye] = useState<ArPhotoEye>('auto');
  // 合照姿勢：先在相機畫面讓寵物做一次動作，拍下來的照片用同一個姿勢（看合照時也能換）
  const [pose, setPose] = useState<PetPhotoPose>('sit');
  const pickPose = (k: PetPhotoPose) => {
    setPose(k);
    const def = PET_PHOTO_POSES.find((x) => x.key === k)!;
    lastTouch.current = Date.now();
    if (down) { setLine(`${mine?.name ?? '寵物'}病倒了，只能乖乖坐著`); return; }
    if (def.motion && !busy && !fetchRef.current) stage.current?.send({ type: 'motion', name: def.motion });
    if (!photo) setLine(k === 'sit' ? '按「合照」和牠拍一張' : `${mine?.name ?? '寵物'}擺好「${def.label}」了，按「合照」拍下來`);
  };
  const poseNow: PetPhotoPose = down ? 'sit' : pose;
  const frameXml = useMemo(() => (mine ? petPoseFrameSvg(mine.parts, { ...look, stage: mine.level.stage }, petColors, eye === 'auto' ? petPoseEye(poseNow) ?? arPhotoEye('auto', face) : arPhotoEye(eye, face), poseNow) : ''), [mine, look.full, look.mood, look.clean, look.face, face, eye, poseNow]); // eslint-disable-line react-hooks/exhaustive-deps

  if (mine && dead) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4], paddingTop: t.space[6], gap: t.space[3] }}>
        <BackHeader title="帶寵物出門" />
        <EmptyState text={`${mine.name}已經離開了，無法帶牠出門`} icon="pet" />
        <Button label="回寵物頁" onPress={() => router.replace('/pet' as never)} testID="pet-ar-back" />
      </SafeAreaView>
    );
  }

  if (!mine) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4], paddingTop: t.space[6], gap: t.space[3] }}>
        <BackHeader title="帶寵物出門" />
        <EmptyState text="先領養寵物，才能帶牠出門。" icon="pet" actionLabel="去領養寵物" actionIcon="pet" onAction={() => router.replace('/pet' as never)} actionTestID="pet-ar-adopt" />
      </SafeAreaView>
    );
  }

  const previewH = photo ? Math.min(winW * (photo.h / photo.w), winW * 1.6) : 0;
  const previewW = photo ? previewH * (photo.w / photo.h) : 0;
  const ps = photo ? previewW / photo.w : 1;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <View style={{ paddingHorizontal: t.space[4] }}>
        <BackHeader title={`帶${mine.name}出門`} />
      </View>
      <View style={{ flex: 1, backgroundColor: t.c.ink, overflow: 'hidden' }} onLayout={onCamLayout} testID="pet-ar-camera">
        {!perm ? null : !perm.granted ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.space[3], padding: t.space[4], backgroundColor: t.c.surfaceSubtle }}>
            <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>需要相機權限，才能讓{mine.name}出現在眼前的畫面裡。相機畫面只在這台手機上顯示，不會上傳。</Text>
            <Button label="允許使用相機" onPress={requestPerm} testID="pet-ar-allow" />
          </View>
        ) : (
          <>
            <CameraView ref={camera} style={{ flex: 1 }} facing="back" active={!photo && appActive} />
            <Pressable style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} accessibilityLabel="讓寵物到這裡" onPress={(e) => { const n = e.nativeEvent as { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number }; putDown(n.locationX ?? n.offsetX ?? cam.w / 2, n.locationY ?? n.offsetY ?? cam.h * 0.82); }} testID="pet-ar-place" />
            {target ? <View pointerEvents="none" style={{ position: 'absolute', left: target.x - 8, top: target.y - 8, width: 16, height: 16, borderRadius: t.radius.pill, borderWidth: 2, borderColor: t.c.surface, backgroundColor: t.c.info, opacity: 0.85 }} testID="pet-ar-target" /> : null}
            {lostWhere ? (
              <Animated.View style={{ position: 'absolute', left: 0, top: 0, transform: lostPos.getTranslateTransform() }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${mine.name}在你${lostWhere}，叫牠回來`} onPress={recall} hitSlop={8} testID="pet-ar-lost"
                  style={{ width: LOST_R * 2, height: LOST_R * 2, borderRadius: t.radius.pill, backgroundColor: t.c.surface, alignItems: 'center', justifyContent: 'center', opacity: 0.94 }}>
                  <Icon name="pet" size={18} color={t.c.ink} />
                  <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: LOST_R * 2, height: LOST_R * 2, alignItems: 'flex-end', justifyContent: 'center', transform: [{ rotate: lostRot.interpolate({ inputRange: [-Math.PI, Math.PI], outputRange: ['-180deg', '180deg'] }) }] }}>
                    <Icon name="postpone" size={14} color={t.c.ink} />
                  </Animated.View>
                </Pressable>
              </Animated.View>
            ) : null}
          </>
        )}
        {cam.w && prefs && !lostWhere ? (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: shadow.w, height: shadow.h, borderRadius: t.radius.pill, backgroundColor: t.c.ink, opacity: shadow.opacity, transform: [...shadowPos.getTranslateTransform(), { rotate: rollDeg }] }} testID="pet-ar-shadow" />
        ) : null}
        {cam.w && prefs ? (
          <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: 0, top: 0, width: box.w, height: box.h, transform: [...pos.getTranslateTransform(), { rotate: rollDeg }] }} testID="pet-ar-pet">
            <PetStage ref={stage} onEvent={onEvent}
              init={{ petId: mine.id, parts: mine.parts, scene: { ...mine.scene, weather: 'sunny' } /* 帶出門不畫背景、不播天氣動作 */, look, stage: mine.level.stage, sound: prefs.sound, skin: prefs.skin, reduced, ar: true }} />
          </Animated.View>
        ) : null}
        {ballDia > 0 ? (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: ballDia, height: ballDia, transform: ballPos.getTranslateTransform() }} testID="pet-ar-ball-toy">
            <SvgXml xml={ballXml} width="100%" height="100%" />
          </Animated.View>
        ) : null}
        <View pointerEvents="none" style={{ position: 'absolute', left: t.space[3], right: t.space[3], top: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.lg, padding: t.space[2], opacity: 0.94 }} accessibilityLiveRegion="polite" testID="pet-ar-say">
          <Text style={[t.type.body, { color: t.c.ink }]}>{lostWhere ? `${mine.name}在你${lostWhere}，點箭頭叫牠回來` : line}</Text>
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: t.space[3], bottom: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.pill, paddingHorizontal: t.space[3], paddingVertical: t.space[1], opacity: 0.94 }} testID="pet-ar-status">
          <Text style={[t.type.caption, { color: down ? t.c.danger : t.c.ink }]}>{mine.name}{down ? '病倒了，回家好好照顧牠' : PET_FACE_LABEL[face]}</Text>
        </View>
        {walk ? (
          <View pointerEvents="none" style={{ position: 'absolute', right: t.space[3], bottom: t.space[3], backgroundColor: t.c.surface, borderRadius: t.radius.lg, padding: t.space[2], alignItems: 'flex-end' }} testID="pet-ar-walk-live">
            <Text style={[t.type.title, { color: t.c.ink }]}>{steps.toLocaleString('en-US')} 步</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>散步 {minutes} 分鐘</Text>
          </View>
        ) : null}
      </View>

      <View style={{ padding: t.space[3], gap: t.space[2] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2], alignItems: 'center' }}>
          <Button label={busy === 'pat' ? '結束' : '摸頭'} size="sm" variant="secondary" onPress={() => interact('pat')} testID="pet-ar-pat" />
          <Button label={busy === 'five' ? '結束' : '擊掌'} size="sm" variant="secondary" onPress={() => interact('five')} testID="pet-ar-five" />
          <Button label={busy === 'feed' ? '結束' : '餵食'} size="sm" variant="secondary" icon="dining" onPress={() => interact('feed')} testID="pet-ar-feed" />
          <Button label={busy === 'ball' || fetching ? '結束' : '丟球'} size="sm" variant="secondary" onPress={() => (fetching ? endFetch() : busy === 'ball' ? interact('ball') : startFetch())} testID="pet-ar-ball" />
          {SIZES.map(([n], i) => <Chip key={n} role="radio" label={n} selected={size === i} onPress={() => setSize(i)} testID={`pet-ar-size-${i}`} />)}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2], alignItems: 'center' }} accessibilityRole="radiogroup" accessibilityLabel="合照動作" testID="pet-ar-poses">
          <Text style={[t.type.caption, { color: t.c.muted }]}>動作</Text>
          {PET_PHOTO_POSES.map((x) => <Chip key={x.key} role="radio" label={x.label} selected={poseNow === x.key} onPress={() => pickPose(x.key)} testID={`pet-ar-pose-${x.key}`} />)}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          <View style={{ flex: 1 }}><Button label="合照" icon="camera" onPress={takePhoto} disabled={!perm?.granted} block testID="pet-ar-shoot" /></View>
          <View style={{ flex: 1 }}>
            {walk ? <Button label="結束散步" icon="walk" variant="outline" onPress={() => finishWalk()} block testID="pet-ar-walk-stop" />
              : <Button label="開始散步" icon="walk" variant="outline" onPress={startWalk} block testID="pet-ar-walk" />}
          </View>
          <View style={{ flex: 1 }}><Button label="記下這裡" icon="place" variant="outline" onPress={rememberHere} loading={locating} block testID="pet-ar-here" /></View>
        </View>
        <Text style={[t.type.caption, { color: t.c.muted }]}>
          {motionOn ? '點畫面空白處放下寵物，再點別的地方牠會走過去；' : '這台裝置沒有轉動感測，寵物會固定在畫面上（點別的地方牠會走過去）；'}散步每 1000 步經驗值 +10（每天最多 {PET_WALK_DAILY_CAP}）。地點只記鄉鎮區、只存在這台手機。
        </Text>
      </View>

      <BottomSheet visible={!!diary} onClose={() => setDiary(null)} title="散步日記" testID="pet-ar-diary"
        footer={<Button label="存成圖片" icon="camera" onPress={saveDiary} loading={savingDiary} block testID="pet-ar-diary-save" />}>
        {diary ? <PetDiaryCard ref={diaryShot} data={diary} petName={mine.name} parts={mine.parts} look={look} stage={mine.level.stage} /> : null}
      </BottomSheet>

      <Modal visible={!!photo} animationType="fade" onRequestClose={() => setPhoto(null)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: t.c.ink, alignItems: 'center', justifyContent: 'center', gap: t.space[4] }}>
          {photo ? (
            <View ref={shot} collapsable={false} style={{ width: previewW, height: previewH, overflow: 'hidden' }} testID="pet-ar-photo">
              <Image source={{ uri: photo.uri }} style={{ width: previewW, height: previewH }} accessibilityLabel={`和${mine.name}的合照`} />
              {(() => {
                const w = photo.rect.w * ps, h = photo.rect.h * ps;
                const fx = (photo.rect.x + photo.rect.w * FOOT.x) * ps, fy = (photo.rect.y + photo.rect.h * FOOT.y) * ps;
                const up = arUpright({ x: fx, y: fy }, { w, h }, photo.roll, FOOT);
                return (
                  <>
                    <View style={{ position: 'absolute', left: up.x, top: up.y, width: w, height: h, transform: [{ rotate: `${up.deg}deg` }] }}>
                      <SvgXml xml={frameXml} width="100%" height="100%" />
                    </View>
                  </>
                );
              })()}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: t.space[2], paddingHorizontal: t.space[4] }} accessibilityRole="radiogroup" accessibilityLabel="合照動作">
            {PET_PHOTO_POSES.map((x) => <Chip key={x.key} role="radio" label={x.label} selected={poseNow === x.key} onPress={() => pickPose(x.key)} testID={`pet-ar-photo-pose-${x.key}`} />)}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: t.space[2], paddingHorizontal: t.space[4] }} accessibilityRole="radiogroup" accessibilityLabel="合照表情">
            {AR_PHOTO_EYES.map(([k, n]) => <Chip key={k} role="radio" label={n} selected={eye === k} onPress={() => setEye(k)} testID={`pet-ar-eye-${k}`} />)}
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[3], paddingHorizontal: t.space[4], alignSelf: 'stretch' }}>
            <View style={{ flex: 1 }}><Button label="重拍" variant="secondary" onPress={() => setPhoto(null)} block testID="pet-ar-retake" /></View>
            <View style={{ flex: 1 }}><Button label="存到相簿" onPress={savePhoto} loading={saving} block testID="pet-ar-save" /></View>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
