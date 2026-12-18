import { checkDevice, compareDevices, type DeviceCandidate, type DeviceSeason } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Badge, BackHeader, BottomSheet, Button, Chip, DashedAction, EmptyState, FormField, Screen, SwipeGroup, SwipeRow, useToast } from '../../components';
import { loadPowerPrefs, savePowerPrefs, type PowerPrefs } from '../../features/tools/store';
import { useTheme } from '../../theme';

const num = (s: string) => (s.trim() === '' ? null : Number(s));
const str = (n: number | null | undefined) => (n == null ? '' : String(n));
const kwh = (n: number) => n.toLocaleString('en-US');

interface Draft { id: string | null; name: string; mode: 'watts' | 'label'; watts: string; hours: string; yearKwh: string; season: DeviceSeason }
const EMPTY: Draft = { id: null, name: '', mode: 'watts', watts: '', hours: '', yearKwh: '', season: 'all' };

/**
 * 新設備耗電評估（#65 §7）：買新電器前，輸入功率×每天時數或能源標章的年耗電量，
 * 算出每月與一年用幾度，比較候選設備哪台最省電。只算度數，不算電費。
 * 全部只存這台手機（`tools.power`），不同步、不寫變更紀錄。
 */
export default function ToolPower() {
  const t = useTheme();
  const toast = useToast();
  const [prefs, setPrefs] = useState<PowerPrefs>({ candidates: [] });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string>();
  useEffect(() => { void loadPowerPrefs().then(setPrefs); }, []);
  const update = (p: PowerPrefs) => { setPrefs(p); void savePowerPrefs(p); };
  const cmp = compareDevices(prefs.candidates);

  const edit = (c: DeviceCandidate) => {
    setErr(undefined);
    setDraft({ id: c.id, name: c.name, mode: c.yearKwh != null ? 'label' : 'watts', watts: str(c.watts), hours: str(c.hoursPerDay), yearKwh: str(c.yearKwh), season: c.season });
  };
  const save = () => {
    if (!draft) return;
    const c: Omit<DeviceCandidate, 'id'> = draft.mode === 'label'
      ? { name: draft.name.trim(), yearKwh: num(draft.yearKwh), season: draft.season }
      : { name: draft.name.trim(), watts: num(draft.watts), hoursPerDay: num(draft.hours), season: draft.season };
    const e = checkDevice(c);
    if (e) return setErr(e);
    const id = draft.id ?? Crypto.randomUUID();
    update({ candidates: draft.id ? prefs.candidates.map((x) => (x.id === id ? { ...c, id } : x)) : [...prefs.candidates, { ...c, id }] });
    setDraft(null);
    toast.show({ message: draft.id ? '已更新設備' : '已新增設備' });
  };
  const remove = (id: string) => {
    const prev = prefs;
    update({ candidates: prefs.candidates.filter((x) => x.id !== id) });
    toast.show({ message: '已移除設備', onUndo: async () => update(prev) });
  };

  return (
    <Screen>
      <BackHeader title="新設備耗電評估" />
      <Text style={[t.type.body, { color: t.c.ink2 }]}>買電器前比一比：每個月、一年各用幾度，哪台最省電。</Text>

      <SwipeGroup>
        {prefs.candidates.map((c, i) => {
          const r = cmp.rows[i];
          return (
            <SwipeRow key={c.id} id={c.id} onPress={() => edit(c)} testID={`power-item-${i}`}
              actions={[{ label: '編輯', icon: 'edit', onPress: () => edit(c) }, { label: '移除', icon: 'delete', onPress: () => remove(c.id) }]}>
              <View style={{ padding: t.space[3], gap: t.space[1] }}>
                <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'center', flexWrap: 'wrap' }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{c.name}</Text>
                  {cmp.best === i ? <Badge label="最省電" tone="ok" /> : null}
                </View>
                <Text style={[t.type.caption, { color: t.c.muted }]}>
                  {c.yearKwh != null ? `標章年耗電 ${c.yearKwh} 度` : `${c.watts} W・每天 ${c.hoursPerDay} 小時`}・{c.season === 'summer' ? '只有夏天（6～9 月）' : '全年'}
                </Text>
                <Text style={[t.type.body, { color: t.c.ink }]} testID={`power-year-${i}`}>一年約 {kwh(r.yearKwh)} 度・使用月份每月約 {kwh(r.monthKwh)} 度</Text>
                {cmp.best != null && r.moreThanBest > 0 ? (
                  <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`power-more-${i}`}>比{prefs.candidates[cmp.best].name}一年多 {kwh(r.moreThanBest)} 度</Text>
                ) : null}
              </View>
            </SwipeRow>
          );
        })}
      </SwipeGroup>
      {!prefs.candidates.length ? <EmptyState icon="utility" text="還沒有要比較的設備。加兩台以上就能比較一年用電與電費。" testID="power-empty" /> : null}
      <DashedAction label="新增設備（例：變頻冷氣 A 款）" onPress={() => { setErr(undefined); setDraft({ ...EMPTY }); }} testID="power-add" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>僅為估算，實際用電依使用習慣而定。只存在這台手機。</Text>

      <BottomSheet visible={!!draft} onClose={() => setDraft(null)} title={draft?.id ? '編輯設備' : '新增設備'} testID="power-sheet"
        footer={<Button label={draft?.id ? '儲存' : '新增'} block onPress={save} testID="power-save" />}>
        {draft ? (
          <>
            <FormField label="名稱" value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder="例：變頻冷氣 A 款" testID="power-name" />
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Chip role="radio" label="功率×時數" selected={draft.mode === 'watts'} onPress={() => setDraft({ ...draft, mode: 'watts' })} testID="power-mode-watts" />
              <Chip role="radio" label="能源標章年耗電量" selected={draft.mode === 'label'} onPress={() => setDraft({ ...draft, mode: 'label' })} testID="power-mode-label" />
            </View>
            {draft.mode === 'watts' ? (
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                <View style={{ flex: 1 }}>
                  <FormField label="功率（W）" value={draft.watts} onChangeText={(v) => setDraft({ ...draft, watts: v })} keyboardType="number-pad" testID="power-watts" />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField label="每天幾小時" value={draft.hours} onChangeText={(v) => setDraft({ ...draft, hours: v })} keyboardType="decimal-pad" testID="power-hours" />
                </View>
              </View>
            ) : (
              <FormField label="年耗電量（度／年）" value={draft.yearKwh} onChangeText={(v) => setDraft({ ...draft, yearKwh: v })} keyboardType="number-pad" testID="power-yearkwh"
                hint="能源效率分級標示上的「年耗電量」；冷氣請選「只有夏天」" />
            )}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Chip role="radio" label="全年使用" selected={draft.season === 'all'} onPress={() => setDraft({ ...draft, season: 'all' })} testID="power-season-all" />
              <Chip role="radio" label="只有夏天（冷氣）" selected={draft.season === 'summer'} onPress={() => setDraft({ ...draft, season: 'summer' })} testID="power-season-summer" />
            </View>
            {err ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="power-error">{err}</Text> : null}
          </>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}
