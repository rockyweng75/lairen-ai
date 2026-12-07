import {
  applyPetPreset, fixPetPattern, isPetPatternHidden, PET_PATTERN_BREED, isPetOptionUnlocked, isPetPropUnlocked, PET_COLOR_NAMES, PET_PART_LABEL, PET_PART_OPTIONS, PET_PRESETS, PET_PROPS, PET_SCENE_LABEL, PET_SCENE_OPTIONS,
  type PetParts, type PetPartKey, type PetProp, type PetScene, type PetSceneKey,
} from '@home/shared';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, SegmentedControl } from '../../components';
import { useTheme } from '../../theme';
import { petColors } from '../../theme/tokens';
import { PetThumb } from './PetCard';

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
  const [error, setError] = useState<string>();
  useEffect(() => { if (visible) { setD(initial); setError(undefined); setTab('pet'); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPart = (k: PetPartKey, v: string) => setD((x) => ({ ...x, parts: fixPetPattern({ ...x.parts, [k]: v } as PetParts) }));
  const setScene = (k: PetSceneKey, v: string) => setD((x) => ({ ...x, scene: { ...x.scene, [k]: v } as PetScene }));
  const toggleProp = (p: PetProp) => setD((x) => ({ ...x, scene: { ...x.scene, props: x.scene.props.includes(p) ? x.scene.props.filter((y) => y !== p) : [...x.scene.props, p] } }));
  const locked = (need: number) => setError(`升到 Lv.${need} 就能用；一起做家事可以讓寵物長大`);
  const habitName = PET_PART_OPTIONS.habit.find((o) => o[0] === d.parts.habit)?.[1] ?? '';
  const save = () => {
    const err = onSave(d);
    if (err) setError(err);
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={adopting ? '領養寵物' : '自訂寵物'} testID="pet-customize"
      footer={<Button label={adopting ? '領養' : '儲存'} onPress={save} block testID="pet-save" />}
      header={<>
        <View style={{ alignItems: 'center' }} testID="pet-preview">
          <PetThumb id="preview" parts={d.parts} look={look} stage={stage} size={120} />
        </View>
        <SegmentedControl value={tab} options={[{ value: 'pet', label: '寵物' }, { value: 'scene', label: '背景' }]} onChange={setTab} testID="pet-tab" />
        {error ? <Text style={[t.type.caption, { color: t.c.danger }]} accessibilityLiveRegion="polite" testID="pet-error">{error}</Text> : null}
      </>}>
      {tab === 'pet' ? <FormField label="名字" value={d.name} onChangeText={(name) => setD((x) => ({ ...x, name }))} maxLength={12} placeholder="例：糰子" testID="pet-name" /> : null}
      {tab === 'pet' ? (
        <View style={{ gap: t.space[3] }}>
          {(Object.keys(PET_PART_OPTIONS) as PetPartKey[]).map((k) => (
            <View key={k} style={{ gap: t.space[1] }}>
              <Text style={[t.type.label, { color: t.c.ink2 }]}>{k === 'habit' ? `${PET_PART_LABEL[k]}（參考真實動物，影響外形、叫聲與動作）` : k === 'pattern' && d.parts.habit === 'dog' ? `${PET_PART_LABEL[k]}（對應名犬特徵）` : PET_PART_LABEL[k]}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {PET_PART_OPTIONS[k].filter(([v]) => k !== 'pattern' || !isPetPatternHidden(d.parts.habit, v as PetParts['pattern'])).map(([v, raw, need]) => {
                  const breedMap = k === 'pattern' ? (PET_PATTERN_BREED[d.parts.habit] ?? null) : null;
                  const breed = breedMap?.[v as PetParts['pattern']];
                  const name = breed ? `${raw}・${breed}` : raw;
                  const open = isPetOptionUnlocked(k, v, level);
                  return <Chip key={v} role="radio" label={open ? name : `${name}・Lv.${need}`} selected={(d.parts as Record<string, unknown>)[k] === v} onPress={() => (open ? setPart(k, v) : locked(need))} testID={`pet-${k}-${v}`} />;
                })}
              </View>
              {k === 'habit' && PET_PRESETS[d.parts.habit] ? (
                <View style={{ alignSelf: 'flex-start' }}>
                  <Button label={`套用${habitName}外型`} variant="outline" size="sm" onPress={() => setD((x) => ({ ...x, parts: applyPetPreset(x.parts, level) }))} testID="pet-preset" />
                </View>
              ) : null}
            </View>
          ))}
          {d.parts.habit === 'magpie' || d.parts.habit === 'macaque' || d.parts.habit === 'deer' ? (
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="pet-color-fixed">{d.parts.habit === 'magpie' ? '台灣藍鵲的顏色依鳥種（花紋）決定' : d.parts.habit === 'macaque' ? '台灣獼猴的毛色依猴種（花紋）決定' : '梅花鹿的毛色依鹿種（花紋）決定'}</Text>
          ) : <View style={{ gap: t.space[1] }}>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>顏色</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {PET_COLOR_NAMES.map((name, i) => (
                <Pressable key={name} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: d.parts.color === i }} onPress={() => setD((x) => ({ ...x, parts: { ...x.parts, color: i } }))} testID={`pet-color-${i}`}
                  style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.pill, backgroundColor: petColors.palettes[i][0], borderWidth: d.parts.color === i ? 3 : 1, borderColor: d.parts.color === i ? t.accent : t.c.border }} />
              ))}
            </View>
          </View>}
        </View>
      ) : (
        <View style={{ gap: t.space[3] }}>
          {(Object.keys(PET_SCENE_OPTIONS) as PetSceneKey[]).map((k) => (
            <View key={k} style={{ gap: t.space[1] }}>
              <Text style={[t.type.label, { color: t.c.ink2 }]}>{PET_SCENE_LABEL[k]}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {PET_SCENE_OPTIONS[k].map(([v, name]) => <Chip key={v} role="radio" label={name} selected={(d.scene as Record<string, unknown>)[k] === v} onPress={() => setScene(k, v)} testID={`pet-${k}-${v}`} />)}
              </View>
            </View>
          ))}
          <View style={{ gap: t.space[1] }}>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>擺設（可複選）</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {PET_PROPS.map(([p, name, need]) => {
                const open = isPetPropUnlocked(p, level);
                return <Chip key={p} label={open ? name : `${name}・Lv.${need}`} selected={d.scene.props.includes(p)} onPress={() => (open ? toggleProp(p) : locked(need))} testID={`pet-prop-${p}`} />;
              })}
            </View>
            <Text style={[t.type.caption, { color: t.c.muted }]}>碗反映飽足、窩反映乾淨；夜晚會回窩睡覺、路燈會亮。窗邊場景的天氣只出現在窗外。</Text>
          </View>
        </View>
      )}
    </BottomSheet>
  );
}
