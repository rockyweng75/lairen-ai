import {
  applyPetPreset, fixPetPattern, isPetPatternHidden, PET_PATTERN_BREED, isPetOptionUnlocked, isPetPropUnlocked, PET_COLOR_NAMES, PET_PART_LABEL, PET_PART_OPTIONS, PET_PRESETS, PET_PROPS, PET_SCENE_LABEL, PET_SCENE_OPTIONS,
  type PetParts, type PetPartKey, type PetProp, type PetScene, type PetSceneKey,
} from '@home/shared';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, SegmentedControl } from '../../components';
import { useTheme } from '../../theme';
import { petColors } from '../../theme/tokens';
import { PetThumb } from './PetCard';

type Section = PetPartKey | PetSceneKey | 'name' | 'color' | 'props';

export interface PetDraft { name: string; parts: PetParts; scene: PetScene }

/**
 * 領養與自訂（issue 147）：寵物部位、顏色、背景；未解鎖的選項標示所需等級。
 * 預覽即時更新，按「儲存」才寫入（可復原）。
 */
export function PetCustomizeSheet({ visible, onClose, initial, level, adopting, onSave, look, stage }: {
  visible: boolean; onClose: () => void; initial: PetDraft; level: number; adopting: boolean;
  onSave: (d: PetDraft) => string | null; look: { full: number; mood: number; clean: number }; stage: number;
}) {
  const t = useTheme();
  const [d, setD] = useState<PetDraft>(initial);
  const [tab, setTab] = useState<'pet' | 'scene'>('pet');
  const [step, setStep] = useState<'type' | 'custom'>(adopting ? 'type' : 'custom');
  const [sec, setSec] = useState<Section>('name');
  const [error, setError] = useState<string>();
  useEffect(() => { if (visible) { setD(initial); setError(undefined); setStep(adopting ? 'type' : 'custom'); setTab('pet'); setSec('name'); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPart = (k: PetPartKey, v: string) => setD((x) => ({ ...x, parts: fixPetPattern({ ...x.parts, [k]: v } as PetParts) }));
  const setScene = (k: PetSceneKey, v: string) => setD((x) => ({ ...x, scene: { ...x.scene, [k]: v } as PetScene }));
  const toggleProp = (p: PetProp) => setD((x) => ({ ...x, scene: { ...x.scene, props: x.scene.props.includes(p) ? x.scene.props.filter((y) => y !== p) : [...x.scene.props, p] } }));
  const locked = (need: number) => setError(`升到 Lv.${need} 就能用；一起做家事可以讓寵物長大`);
  const habitName = PET_PART_OPTIONS.habit.find((o) => o[0] === d.parts.habit)?.[1] ?? '';
  /** 選類型時直接套用該動物的預設外型；之後再到「自訂」細調 */
  const pickHabit = (v: string) => setD((x) => (x.parts.habit === v ? x : { ...x, parts: applyPetPreset(fixPetPattern({ ...x.parts, habit: v } as PetParts), level) }));
  const goCustom = () => { setError(undefined); setStep('custom'); setTab('pet'); setSec('name'); };
  const save = () => {
    const err = onSave(d);
    if (err) setError(err);
  };
  const partKeys = Object.keys(PET_PART_OPTIONS) as PetPartKey[];
  const colorFixed = d.parts.habit === 'magpie' || d.parts.habit === 'macaque' || d.parts.habit === 'deer';
  const sections: { key: Section; label: string }[] = tab === 'pet'
    ? [{ key: 'name', label: '名字' }, ...partKeys.filter((k) => k !== 'habit').map((k) => ({ key: k as Section, label: PET_PART_LABEL[k] })), { key: 'color', label: '顏色' }]
    : [...(Object.keys(PET_SCENE_OPTIONS) as PetSceneKey[]).map((k) => ({ key: k as Section, label: PET_SCENE_LABEL[k] })), { key: 'props', label: '擺設' }];
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] } as const;
  const partChips = (k: PetPartKey, pick: (v: string) => void = (v) => setPart(k, v)) => (
    <View style={row}>
      {PET_PART_OPTIONS[k].filter(([v]) => k !== 'pattern' || !isPetPatternHidden(d.parts.habit, v as PetParts['pattern'])).map(([v, raw, need]) => {
        const breed = k === 'pattern' ? PET_PATTERN_BREED[d.parts.habit]?.[v as PetParts['pattern']] : undefined;
        const name = breed ? `${raw}・${breed}` : raw;
        const open = isPetOptionUnlocked(k, v, level);
        return <Chip key={v} role="radio" label={open ? name : `${name}・Lv.${need}`} selected={(d.parts as Record<string, unknown>)[k] === v} onPress={() => (open ? pick(v) : locked(need))} testID={`pet-${k}-${v}`} />;
      })}
    </View>
  );
  const hint = (text: string, testID?: string) => <Text style={[t.type.caption, { color: t.c.muted }]} testID={testID}>{text}</Text>;
  const body = () => {
    if (step === 'type') return (
      <>
        {hint('參考真實動物，影響外形、叫聲與動作；選好後可以再自訂各部位')}
        {partChips('habit', pickHabit)}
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
          {PET_COLOR_NAMES.map((name, i) => (
            <Pressable key={name} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: d.parts.color === i }} onPress={() => setD((x) => ({ ...x, parts: { ...x.parts, color: i } }))} testID={`pet-color-${i}`}
              style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.pill, backgroundColor: petColors.palettes[i][0], borderWidth: d.parts.color === i ? 3 : 1, borderColor: d.parts.color === i ? t.accent : t.c.border }} />
          ))}
        </View>
      );
    if (sec === 'props') return (
      <>
        <View style={row}>
          {PET_PROPS.map(([p, name, need]) => {
            const open = isPetPropUnlocked(p, level);
            return <Chip key={p} label={open ? name : `${name}・Lv.${need}`} selected={d.scene.props.includes(p)} onPress={() => (open ? toggleProp(p) : locked(need))} testID={`pet-prop-${p}`} />;
          })}
        </View>
        {hint('可複選。碗反映飽足、窩反映乾淨；夜晚會回窩睡覺、路燈會亮。窗邊場景的天氣只出現在窗外。')}
      </>
    );
    if (tab === 'scene') {
      const k = sec as PetSceneKey;
      return (
        <View style={row}>
          {PET_SCENE_OPTIONS[k].map(([v, name]) => <Chip key={v} role="radio" label={name} selected={(d.scene as Record<string, unknown>)[k] === v} onPress={() => setScene(k, v)} testID={`pet-${k}-${v}`} />)}
        </View>
      );
    }
    return (
      <>
        {sec === 'pattern' && d.parts.habit === 'dog' ? hint('花紋對應名犬特徵') : null}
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
          <PetThumb id="preview" parts={d.parts} look={look} stage={stage} size={120} />
        </View>
        {step === 'type' ? <Text style={[t.type.label, { color: t.c.ink2, textAlign: 'center' }]}>第 1 步：選寵物類型</Text> : <>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>{adopting ? `第 2 步：自訂${habitName}` : habitName}</Text>
          <Button label="換類型" variant="outline" size="sm" onPress={() => { setError(undefined); setStep('type'); }} testID="pet-change-type" />
        </View>
        <SegmentedControl value={tab} options={[{ value: 'pet', label: '寵物' }, { value: 'scene', label: '背景' }]} onChange={(v) => { setTab(v); setSec(v === 'pet' ? 'name' : 'time'); }} testID="pet-tab" />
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
      </>}>
      <View style={{ gap: t.space[2], minHeight: 180 }}>{body()}</View>
    </BottomSheet>
  );
}
