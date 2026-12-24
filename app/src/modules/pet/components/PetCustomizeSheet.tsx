import {
  applyPetPreset, fixPetPattern, isPetPatternHidden, PET_PATTERN_BREED, isPetOptionUnlocked, isPetPropUnlocked, isPetSceneUnlocked, PET_FAR_GROUND, petTimeOfDay, PET_COLOR_NAMES, PET_PART_LABEL, PET_PART_OPTIONS, PET_PRESETS, PET_PROPS, PET_SCENE_LABEL, PET_SCENE_OPTIONS,
  type PetParts, type PetPartKey, type PetProp, type PetScene, type PetSceneKey,
  PET_LOCKED_PARTS, PET_ACC_COLOR_NAMES, PET_ACC_TINTABLE, PET_MOVABLE_PROPS, movePetProp, PET_PERSONA_FAVORITES, type PetPersona, PET_BG_PROPS, PET_BG_DECOR, petBgDecorShown,
  petPropPrice, type PetOwned, DEFAULT_PET_ROOM, PET_ROOM_GROUNDS, PET_ROOM_WALLS, PET_STAY_OPTIONS, PET_YARD_FARS, petSpaceScene, type PetRoom, type PetSpace,
} from '@home/shared';
import { ReactNode, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { BottomSheet, Button, FormField, SegmentedControl, Toggle } from '../../../components';
import { Icon } from '../../../components/Icon';
import { useTheme } from '../../../theme';
import { PetSceneImage, PetThumb, type PetLook } from './PetCard';

type Section = PetPartKey | PetSceneKey | 'name' | 'color' | 'props' | 'accColor' | 'stay' | 'wall' | 'roomGround' | 'roomProps';
type Tab = 'pet' | 'weather' | 'yard' | 'room';
/** 戶外才擺得出來的舊擺設（花圃、樹、圍籬、路燈）；室內清單不列 */
const OUTDOOR_PROPS: readonly string[] = ['flowers', 'tree', 'fence', 'lamp'];
const TAB_FIRST: Record<Tab, Section> = { pet: 'acc', weather: 'time', yard: 'far', room: 'wall' };

export interface PetDraft { name: string; parts: PetParts; scene: PetScene }

/**
 * 領養與自訂（issue 147）：寵物部位、顏色、背景；未解鎖的選項標示所需等級。
 * 預覽即時更新，按「儲存」才寫入（可復原）。
 */
export function PetCustomizeSheet({ visible, onClose, initial, level, adopting, onSave, look, stage, persona, festival, shop }: {
  visible: boolean; onClose: () => void; initial: PetDraft; level: number; adopting: boolean;
  onSave: (d: PetDraft) => string | null; look: PetLook; stage: number;
  /** issue 201 個性：[代號, 名稱, 說明]（由寵物 id 固定） */
  persona?: readonly [string, string, string];
  /** issue 207 節日裝扮開關（只存在裝置，立即生效） */
  festival?: { on: boolean; onChange: (v: boolean) => void };
  /** 小窩點數：兌換過的擺設、剩下的點數、兌換（回傳錯誤訊息）；領養中沒有 */
  shop?: { owned: PetOwned; points: number; onBuy: (prop: string) => string | null };
}) {
  const t = useTheme();
  const { width: winW } = useWindowDimensions();
  const width = Math.min(winW, 640);
  const [d, setD] = useState<PetDraft>(initial);
  const [tab, setTab] = useState<Tab>('pet');
  const [step, setStep] = useState<'type' | 'custom'>(adopting ? 'type' : 'custom');
  const [sec, setSec] = useState<Section>('name');
  const [error, setError] = useState<string>();
  /** 正在確認兌換的擺設（與要放進哪個空間） */
  const [buying, setBuying] = useState<{ p: PetProp; space: PetSpace } | null>(null);
  const confirmBuy = () => {
    if (!buying || !shop) return;
    const b = buying; setBuying(null);
    const err = shop.onBuy(b.p);
    if (err) { setError(err); return; }
    if (b.space === 'in') setD((x) => { const r = x.scene.room ?? DEFAULT_PET_ROOM; return r.props.includes(b.p) ? x : { ...x, scene: { ...x.scene, room: { ...r, props: [...r.props, b.p] } } }; });
    else setD((x) => (x.scene.props.includes(b.p) ? x : { ...x, scene: { ...x.scene, props: [...x.scene.props, b.p] } }));
  };
  useEffect(() => { if (visible) { setD(initial); setError(undefined); setBuying(null); setStep(adopting ? 'type' : 'custom'); setTab('pet'); setSec(adopting ? 'name' : 'acc'); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPart = (k: PetPartKey, v: string) => setD((x) => ({ ...x, parts: fixPetPattern({ ...x.parts, [k]: v } as PetParts) }));
  /** 換遠景時一併帶入相配的地面（之後仍可改） */
  const setScene = (k: PetSceneKey, v: string) => setD((x) => ({ ...x, scene: { ...x.scene, [k]: v, ...(k === 'far' ? { ground: PET_FAR_GROUND[v as PetScene['far']] } : {}) } as PetScene }));
  const toggleProp = (p: PetProp) => setD((x) => ({ ...x, scene: { ...x.scene, props: x.scene.props.includes(p) ? x.scene.props.filter((y) => y !== p) : [...x.scene.props, p] } }));
  /** 室內（牆面、地板、擺設、位置） */
  const room = d.scene.room ?? DEFAULT_PET_ROOM;
  const setRoom = (f: (r: PetRoom) => PetRoom) => setD((x) => ({ ...x, scene: { ...x.scene, room: f(x.scene.room ?? DEFAULT_PET_ROOM) } }));
  const roomScene = petSpaceScene({ ...d.scene, room }, 'in');
  const toggleRoomProp = (p: PetProp) => setRoom((r) => ({ ...r, props: r.props.includes(p) ? r.props.filter((y) => y !== p) : [...r.props, p] }));
  const moveRoom = (p: PetProp, dir: -1 | 1) => setRoom((r) => ({ ...r, layout: movePetProp(petSpaceScene({ ...d.scene, room: r }, 'in'), p, dir).layout }));
  const resetRoomPos = (p: PetProp) => setRoom((r) => { const { [p]: _drop, ...rest } = r.layout ?? {}; return { ...r, layout: rest }; });
  /** 天氣分頁的預覽：固定室內時畫室內，其他畫戶外 */
  const stayScene = d.scene.stay === 'in' ? roomScene : d.scene;
  const locked = (need: number) => setError(need > 0 ? '還沒解鎖；一起做家事可以讓寵物長大' : '還沒解鎖');
  const habitName = PET_PART_OPTIONS.habit.find((o) => o[0] === d.parts.habit)?.[1] ?? '';
  /** 選類型時直接套用該動物的預設外型；之後再到「自訂」細調 */
  const pickHabit = (v: string) => setD((x) => (x.parts.habit === v ? x : { ...x, parts: applyPetPreset(fixPetPattern({ ...x.parts, habit: v } as PetParts), level) }));
  const goCustom = () => { setError(undefined); setStep('custom'); setTab('pet'); setSec('name'); };
  const save = () => {
    const err = onSave(d);
    if (err) setError(err);
  };
  const partKeys = Object.keys(PET_PART_OPTIONS) as PetPartKey[];
  /** 配件後面接「配件顏色」 */
  const withAccColor = (list: { key: Section; label: string }[]) => list.flatMap((x) => (x.key === 'acc' ? [x, { key: 'accColor' as Section, label: '配件顏色' }] : [x]));
  const move = (p: PetProp, dir: -1 | 1) => setD((x) => ({ ...x, scene: movePetProp(x.scene, p, dir) }));
  const resetPos = (p: PetProp) => setD((x) => { const { [p]: _drop, ...rest } = x.scene.layout ?? {}; return { ...x, scene: { ...x.scene, layout: rest } }; });
  const colorFixed = d.parts.habit === 'magpie' || d.parts.habit === 'macaque' || d.parts.habit === 'deer';
  const sections: { key: Section; label: string }[] = tab === 'pet'
    ? withAccColor(adopting
      ? [{ key: 'name', label: '名字' }, ...partKeys.filter((k) => k !== 'habit').map((k) => ({ key: k as Section, label: PET_PART_LABEL[k] })), { key: 'color', label: '顏色' }]
      // 領養後只能換配件與特徵（種類、名字、天生外型鎖定）
      : partKeys.filter((k) => !PET_LOCKED_PARTS.includes(k)).map((k) => ({ key: k as Section, label: PET_PART_LABEL[k] })))
    : tab === 'weather' ? [{ key: 'time', label: PET_SCENE_LABEL.time }, { key: 'season', label: PET_SCENE_LABEL.season }, { key: 'weather', label: PET_SCENE_LABEL.weather }, { key: 'stay', label: '待在哪' }]
      : tab === 'yard' ? [{ key: 'far', label: PET_SCENE_LABEL.far }, { key: 'ground', label: PET_SCENE_LABEL.ground }, { key: 'props', label: '擺設' }]
        : [{ key: 'wall', label: '牆面' }, { key: 'roomGround', label: '地板' }, { key: 'roomProps', label: '擺設' }];
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] } as const;
  const thumbW = Math.floor((width - t.space[5] * 2 - t.space[2] * 2) / 3) - 1;
  const sceneW = Math.floor((width - t.space[5] * 2 - t.space[2]) / 2) - 1;
  const now = petTimeOfDay(d.scene);
  const petCard = (key: string, label: string, parts: PetParts, selected: boolean, need: number | null, onPress: () => void, testID: string, i: number, role: 'radio' | 'button' = 'radio') => (
    <ShowcaseCard key={key} label={label} selected={selected} need={need} onPress={onPress} testID={testID} width={thumbW} role={role}>
      <PetThumb id={`o${i}${sec.slice(0, 3)}`} parts={parts} look={look} stage={stage} size={thumbW - t.space[2] * 2} />
    </ShowcaseCard>
  );
  const sceneCard = (key: string, label: string, scene: PetScene, selected: boolean, need: number | null, onPress: () => void, testID: string, i: number, role: 'radio' | 'button' = 'radio') => (
    <ShowcaseCard key={key} label={label} selected={selected} need={need} onPress={onPress} testID={testID} width={sceneW} role={role} flush>
      <PetSceneImage id={`s${i}${sec.slice(0, 3)}`} parts={d.parts} scene={scene} look={look} stage={stage} time={petTimeOfDay(scene)} height={Math.round(sceneW * 0.75)} emote={false} />
    </ShowcaseCard>
  );
  /** 八種個性喜愛的配件與擺設：選項名稱後標「最愛」 */
  const fav = persona ? PET_PERSONA_FAVORITES[persona[0] as PetPersona] : undefined;
  const loved = (k: 'acc' | 'props', v: string) => !!fav?.[k].includes(v);
  const favNames = (k: 'acc' | 'props') => (fav?.[k] ?? []).map((v) => (k === 'acc' ? PET_PART_OPTIONS.acc.find((o) => o[0] === v)?.[1] : PET_PROPS.find((o) => o[0] === v)?.[1]) ?? v).join('、');
  const partChips = (k: PetPartKey) => (
    <View style={row}>
      {PET_PART_OPTIONS[k].filter(([v]) => k !== 'pattern' || !isPetPatternHidden(d.parts.habit, v as PetParts['pattern'])).map(([v, raw, need], i) => {
        const breed = k === 'pattern' ? PET_PATTERN_BREED[d.parts.habit]?.[v as PetParts['pattern']] : undefined;
        const open = isPetOptionUnlocked(k, v, level);
        const parts = k === 'habit' ? applyPetPreset(fixPetPattern({ ...d.parts, habit: v } as PetParts), level) : fixPetPattern({ ...d.parts, [k]: v } as PetParts);
        const label = k === 'acc' && loved('acc', v) ? `${raw}（最愛）` : raw;
        return petCard(v, breed ? `${breed}\n${label}` : label, parts, (d.parts as Record<string, unknown>)[k] === v, open ? null : need, () => (open ? (k === 'habit' ? pickHabit(v) : setPart(k, v)) : locked(need)), `pet-${k}-${v}`, i);
      })}
    </View>
  );
  const hint = (text: string, testID?: string) => <Text style={[t.type.caption, { color: t.c.muted }]} testID={testID}>{text}</Text>;
  const body = () => {
    if (step === 'type') return (
      <>
        {hint('參考真實動物，影響外形、叫聲與動作；選好後可以再自訂各部位')}
        {partChips('habit')}
      </>
    );
    if (sec === 'name') return (
      <>
        <FormField label="名字" value={d.name} onChangeText={(name) => setD((x) => ({ ...x, name }))} maxLength={12} placeholder="例：糰子" testID="pet-name" />
        {PET_PRESETS[d.parts.habit] ? (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button label={`恢復${habitName}外型`} variant="outline" size="sm" onPress={() => setD((x) => ({ ...x, parts: applyPetPreset(x.parts, level) }))} testID="pet-preset" />
          </View>
        ) : null}
      </>
    );
    if (sec === 'color') return colorFixed
      ? hint(d.parts.habit === 'magpie' ? '台灣藍鵲的顏色依鳥種（花紋）決定' : d.parts.habit === 'macaque' ? '台灣獼猴的毛色依猴種（花紋）決定' : '梅花鹿的毛色依鹿種（花紋）決定', 'pet-color-fixed')
      : (
        <View style={row}>
          {PET_COLOR_NAMES.map((name, i) => petCard(name, name, { ...d.parts, color: i }, d.parts.color === i, null, () => setD((x) => ({ ...x, parts: { ...x.parts, color: i } })), `pet-color-${i}`, i))}
        </View>
      );
    if (sec === 'accColor') return PET_ACC_TINTABLE.includes(d.parts.acc)
      ? (
        <View style={row}>
          {PET_ACC_COLOR_NAMES.map((name, i) => petCard(name, name, { ...d.parts, accColor: i }, (d.parts.accColor ?? 0) === i, null, () => setD((x) => ({ ...x, parts: { ...x.parts, accColor: i } })), `pet-acc-color-${i}`, i))}
        </View>
      )
      : hint(d.parts.acc === 'none' ? '先在「配件」選一個配件，再來換顏色' : '這個配件維持原本的顏色', 'pet-acc-color-fixed');
    if (sec === 'props' || sec === 'roomProps') {
      const space: PetSpace = sec === 'roomProps' ? 'in' : 'out', indoor = space === 'in';
      const base = indoor ? roomScene : d.scene, have = base.props;
      const toggle = indoor ? toggleRoomProp : toggleProp, mv = indoor ? moveRoom : move, reset = indoor ? resetRoomPos : resetPos;
      const pre = indoor ? 'pet-room' : 'pet';
      const placed = PET_MOVABLE_PROPS.filter((p) => have.includes(p));
      /* 只列這個空間擺得出來的：室內不列花圃、樹等戶外擺設；背景裝置依室內／室外限定 */
      const fits = (p: string) => (indoor ? !OUTDOOR_PROPS.includes(p) : true) && (!PET_BG_DECOR[p] || petBgDecorShown(p, indoor));
      return (
        <>
          {shop ? <Text style={[t.type.label, { color: t.c.ink }]} testID="pet-points">小窩點數 {shop.points} 點</Text> : null}
          {shop ? hint('做家事、散步累積；可以提早兌換還沒解鎖的擺設（兌換不會降等級，兌換後一直都能用）', 'pet-points-hint') : null}
          {([['furniture', '傢俱與玩具', PET_PROPS.filter(([p]) => !PET_BG_PROPS.includes(p) && fits(p))], ['background', '背景裝置', PET_PROPS.filter(([p]) => PET_BG_PROPS.includes(p) && fits(p))]] as const).map(([g, title, list]) => (
            <View key={g} style={{ gap: t.space[2] }} testID={`${pre}-props-${g}`}>
              <Text style={[t.type.label, { color: t.c.ink2 }]}>{title}</Text>
              <View style={row}>
                {list.map(([p, name, need], i) => {
                  const open = isPetPropUnlocked(p, level, shop?.owned);
                  const price = petPropPrice(p), label = loved('props', p) ? `${name}（最愛）` : name;
                  /* 還沒解鎖：可以用小窩點數兌換（標價格） */
                  return sceneCard(p, !open && shop && price ? `${label}\n${price} 點` : label, { ...base, props: [p] }, have.includes(p), open ? null : need, () => (open ? toggle(p) : shop && price ? (setError(undefined), setBuying({ p, space })) : locked(need)), `${pre}-prop-${p}`, i, 'button');
                })}
              </View>
            </View>
          ))}
          {hint(indoor
            ? '可複選。在舞台上點傢俱，寵物會走過去用（坐沙發、泡浴缸…）。碗反映飽足、窩反映乾淨；晚上、下雨、太熱太冷時寵物會待在室內。掛畫、掛鐘、相框牆只在室內出現，可以左右移；室內的天氣只出現在窗外。'
            : '可複選。在舞台上點鞦韆、彈跳床等，寵物會走過去玩。天氣好的時候寵物會跑到戶外玩；夜晚路燈會亮。背景裝置位置固定，大多只在戶外出現。')}
          {fav && persona ? hint(`${persona[1]}的寵物最愛：${favNames('props')}；擺出來牠常會走過去。`, `${pre}-fav-props`) : null}
          {placed.length ? (
            <View style={{ gap: t.space[2], paddingTop: t.space[2] }} testID={`${pre}-layout`}>
              <Text style={[t.type.label, { color: t.c.ink2 }]}>擺放位置</Text>
              {hint(indoor ? '自己佈置房間：左右移動擺設，上方預覽會跟著變。寵物睡覺會走到窩的位置。' : '自己佈置院子：左右移動擺設，上方預覽會跟著變。')}
              {placed.map((p) => {
                const name = PET_PROPS.find((o) => o[0] === p)?.[1] ?? p;
                return (
                  <View key={p} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[2] }}>
                    <Text style={[t.type.body, { color: t.c.ink, flexGrow: 1, minWidth: 64 }]}>{name}</Text>
                    <Button label="左移" variant="outline" size="sm" onPress={() => mv(p, -1)} accessibilityLabel={`${name}左移`} testID={`${pre}-move-${p}-left`} />
                    <Button label="右移" variant="outline" size="sm" onPress={() => mv(p, 1)} accessibilityLabel={`${name}右移`} testID={`${pre}-move-${p}-right`} />
                    {base.layout?.[p] != null ? <Button label="放回原位" variant="secondary" size="sm" onPress={() => reset(p)} accessibilityLabel={`${name}放回原位`} testID={`${pre}-move-${p}-reset`} /> : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </>
      );
    }
    if (sec === 'stay') return (
      <>
        <View style={row}>
          {PET_STAY_OPTIONS.map(([v, name], i) => sceneCard(v, name, v === 'in' ? roomScene : d.scene, (d.scene.stay ?? 'auto') === v, null, () => setD((x) => ({ ...x, scene: { ...x.scene, stay: v } })), `pet-stay-${v}`, i))}
        </View>
        {hint('自己決定：天氣好會跑到戶外玩，晚上、睡覺、下雨、打雷、下雪、太熱或太冷時回到屋裡；好動、獨立的比較常往外跑。', 'pet-stay-hint')}
      </>
    );
    if (sec === 'wall') return (
      <View style={row}>
        {PET_ROOM_WALLS.map(([v, name, need], i) => { const open = level >= need; return sceneCard(v, name, petSpaceScene({ ...d.scene, room: { ...room, wall: v } }, 'in'), room.wall === v, open ? null : need, () => (open ? setRoom((r) => ({ ...r, wall: v })) : locked(need)), `pet-wall-${v}`, i); })}
      </View>
    );
    if (sec === 'roomGround') return (
      <View style={row}>
        {PET_ROOM_GROUNDS.map(([v, name, need], i) => { const open = level >= need; return sceneCard(v, name, petSpaceScene({ ...d.scene, room: { ...room, ground: v } }, 'in'), room.ground === v, open ? null : need, () => (open ? setRoom((r) => ({ ...r, ground: v })) : locked(need)), `pet-roomGround-${v}`, i); })}
      </View>
    );
    if (tab !== 'pet') {
      const k = sec as PetSceneKey;
      /* 時段、季節、天氣兩個空間共用（固定室內時預覽室內）；遠景、地面是戶外 */
      const list = k === 'far' ? PET_YARD_FARS : PET_SCENE_OPTIONS[k];
      return (
        <View style={row}>
          {list.map(([v, name, need], i) => { const open = isPetSceneUnlocked(k, v, level); const next = { ...d.scene, [k]: v, ...(k === 'far' ? { ground: PET_FAR_GROUND[v as PetScene['far']] } : {}) } as PetScene; return sceneCard(v, name, tab === 'weather' && d.scene.stay === 'in' ? petSpaceScene(next, 'in') : next, (d.scene as Record<string, unknown>)[k] === v, open ? null : need, () => (open ? setScene(k, v) : locked(need)), `pet-${k}-${v}`, i); })}
        </View>
      );
    }
    return (
      <>
        {sec === 'pattern' && d.parts.habit === 'dog' ? hint('花紋對應名犬特徵') : null}
        {sec === 'acc' && fav && persona ? hint(`${persona[1]}的寵物最愛：${favNames('acc')}；換上會很開心。`, 'pet-fav-acc') : null}
        {partChips(sec as PetPartKey)}
      </>
    );
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={adopting ? '領養寵物' : '自訂寵物'} testID="pet-customize"
      footer={step === 'type'
        ? <Button label={`下一步：自訂${habitName}`} onPress={goCustom} block testID="pet-next" />
        : <Button label={adopting ? '領養' : '儲存'} onPress={save} block testID="pet-save" />}
      header={<>
        <View style={{ alignItems: 'center' }} testID="pet-preview">
          {step === 'custom' && tab !== 'pet'
            ? <PetSceneImage id="preview" parts={d.parts} scene={tab === 'room' ? roomScene : tab === 'weather' ? stayScene : d.scene} look={look} stage={stage} time={now} height={120} emote={false} />
            : <PetThumb id="preview" parts={d.parts} look={look} stage={stage} size={120} />}
        </View>
        {persona ? <Text style={[t.type.caption, { color: t.c.muted, textAlign: 'center' }]} testID="pet-persona-info">個性：{persona[1]}・{persona[2]}</Text> : null}
        {step === 'type' ? <Text style={[t.type.label, { color: t.c.ink2, textAlign: 'center' }]}>第 1 步：選寵物類型</Text> : <>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>{adopting ? `第 2 步：自訂${habitName}（領養後只能換配件）` : `${habitName}・換配件`}</Text>
          <Button label="換類型" variant="outline" size="sm" onPress={() => { setError(undefined); setStep('type'); }} testID="pet-change-type" />
        </View>
        <SegmentedControl value={tab} options={[{ value: 'pet', label: '寵物' }, { value: 'weather', label: '天氣' }, { value: 'yard', label: '戶外' }, { value: 'room', label: '室內' }]} onChange={(v) => { setTab(v); setSec(v === 'pet' && adopting ? 'name' : TAB_FIRST[v]); }} testID="pet-tab" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ borderBottomWidth: 1, borderColor: t.c.border }} contentContainerStyle={{ gap: t.space[1] }}>
          {sections.map((x) => {
            const on = x.key === sec;
            return (
              <Pressable key={x.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setSec(x.key)} testID={`pet-sec-${x.key}`}
                style={{ minHeight: t.size.touch, justifyContent: 'center', paddingHorizontal: t.space[3], borderBottomWidth: 3, borderColor: on ? t.accent : 'transparent' }}>
                <Text style={[t.type.label, { color: on ? t.c.ink : t.c.muted }]}>{x.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        </>}
        {error ? <Text style={[t.type.caption, { color: t.c.danger }]} accessibilityLiveRegion="polite" testID="pet-error">{error}</Text> : null}
        {buying && shop ? (
          <View style={{ gap: t.space[2], padding: t.space[3], borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.accent, backgroundColor: t.accentTint }} testID="pet-buy" accessibilityLiveRegion="polite">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>兌換「{PET_PROPS.find((o) => o[0] === buying.p)?.[1] ?? buying.p}」？</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>用 {petPropPrice(buying.p)} 點兌換（目前 {shop.points} 點）。兌換後一直都能用，會直接擺進{buying.space === 'in' ? '室內' : '戶外'}，記得按「儲存」。</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Button label="兌換" size="sm" onPress={confirmBuy} testID="pet-buy-confirm" />
              <Button label="取消" variant="secondary" size="sm" onPress={() => setBuying(null)} testID="pet-buy-cancel" />
            </View>
          </View>
        ) : null}
      </>}>
      <View style={{ gap: t.space[2], minHeight: 180 }}>{body()}</View>
      {festival && step === 'custom' && tab === 'weather' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingTop: t.space[2] }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>節日裝扮</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>春節、中秋、聖誕自動換上節日擺設；沒戴配件時戴上節日配件</Text>
          </View>
          <Toggle value={festival.on} onValueChange={festival.onChange} accessibilityLabel="節日裝扮" testID="pet-festival" />
        </View>
      ) : null}
    </BottomSheet>
  );
}


/** 展示窗卡片：縮圖＋名稱；未解鎖時只顯示鎖頭（不顯示等級） */
function ShowcaseCard({ label, selected, need, onPress, testID, width, role, flush, children }: {
  label: string; selected: boolean; need: number | null; onPress: () => void; testID: string; width: number; role: 'radio' | 'button'; flush?: boolean; children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={need == null ? label.replaceAll('\n', ' ') : `${label.replaceAll('\n', ' ')}，未解鎖`}
      accessibilityState={role === 'radio' ? { checked: selected } : { selected }} aria-checked={role === 'radio' ? selected : undefined} onPress={onPress} testID={testID}
      style={{ width, borderRadius: t.radius.lg, borderWidth: selected ? 2 : 1, borderColor: selected ? t.accent : t.c.border, backgroundColor: selected ? t.accentTint : t.c.surface, overflow: 'hidden', alignItems: 'center', paddingTop: flush ? 0 : t.space[2], paddingBottom: t.space[2], gap: t.space[1] }}>
      <View style={{ opacity: need == null ? 1 : 0.45 }}>{children}</View>
      <Text numberOfLines={2} style={[t.type.caption, { color: selected ? t.accent : t.c.ink2, textAlign: 'center', paddingHorizontal: t.space[1] }]}>{label}</Text>
      {need != null ? <View style={{ position: 'absolute', top: t.space[1], right: t.space[1], width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface, borderWidth: 1, borderColor: t.c.border }}><Icon name="lock" size={12} color={t.c.muted} /></View> : null}
    </Pressable>
  );
}
