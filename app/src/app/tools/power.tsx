import { checkDevice, compareDevices, formatNtd, POWER_BASE_DEFAULT, TAIPOWER_CHECKED, TAIPOWER_SOURCE, type DeviceCandidate, type DeviceSeason } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Badge, BackHeader, BottomSheet, Button, Card, Chip, FormField, Screen, SwipeGroup, SwipeRow, useToast } from '../../components';
import { loadPowerPrefs, savePowerPrefs, type PowerPrefs } from '../../features/tools/store';
import { useTheme } from '../../theme';

const num = (s: string) => (s.trim() === '' ? null : Number(s));
const str = (n: number | null | undefined) => (n == null ? '' : String(n));
const YEARS = [5, 10, 15];

interface Draft { id: string | null; name: string; mode: 'watts' | 'label'; watts: string; hours: string; yearKwh: string; price: string; season: DeviceSeason }
const EMPTY: Draft = { id: null, name: '', mode: 'watts', watts: '', hours: '', yearKwh: '', price: '', season: 'all' };

/**
 * 新設備耗電評估（#65 §7）：買新電器前，輸入功率×每天時數或能源標章的年耗電量，
 * 依台電住宅累進電價算出「加上這台後每年多付的電費」，比較幾台候選設備的總花費與回本年數。
 * 全部只存這台手機（`tools.power`），不同步、不寫變更紀錄。
 */
export default function ToolPower() {
  const t = useTheme();
  const toast = useToast();
  const [prefs, setPrefs] = useState<PowerPrefs>({ base: null, years: 10, candidates: [] });
  const [baseText, setBaseText] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string>();
  useEffect(() => { void loadPowerPrefs().then((p) => { setPrefs(p); setBaseText(str(p.base)); }); }, []);
  const update = (p: PowerPrefs) => { setPrefs(p); void savePowerPrefs(p); };

  const base = prefs.base ?? POWER_BASE_DEFAULT;
  const cmp = compareDevices(prefs.candidates, base, prefs.years);
  const nameOf = (i: number) => prefs.candidates[i]?.name ?? '';

  const saveBase = () => {
    const b = num(baseText);
    if (b != null && !(b >= 0 && b <= 5000)) { toast.show({ message: '每月用電需介於 0～5000 度' }); setBaseText(str(prefs.base)); return; }
    update({ ...prefs, base: b == null ? null : Math.round(b) });
  };
  const edit = (c: DeviceCandidate) => {
    setErr(undefined);
    setDraft({ id: c.id, name: c.name, mode: c.yearKwh != null ? 'label' : 'watts', watts: str(c.watts), hours: str(c.hoursPerDay), yearKwh: str(c.yearKwh), price: str(c.price), season: c.season });
  };
  const save = () => {
    if (!draft) return;
    const c: Omit<DeviceCandidate, 'id'> = draft.mode === 'label'
      ? { name: draft.name.trim(), yearKwh: num(draft.yearKwh), price: num(draft.price), season: draft.season }
      : { name: draft.name.trim(), watts: num(draft.watts), hoursPerDay: num(draft.hours), price: num(draft.price), season: draft.season };
    const e = checkDevice(c);
    if (e) return setErr(e);
    const id = draft.id ?? Crypto.randomUUID();
    const next = draft.id ? prefs.candidates.map((x) => (x.id === id ? { ...c, id } : x)) : [...prefs.candidates, { ...c, id }];
    update({ ...prefs, candidates: next });
    setDraft(null);
    toast.show({ message: draft.id ? '已更新設備' : '已新增設備' });
  };
  const remove = (id: string) => {
    const prev = prefs;
    update({ ...prefs, candidates: prefs.candidates.filter((x) => x.id !== id) });
    toast.show({ message: '已移除設備', onUndo: async () => update(prev) });
  };

  return (
    <Screen>
      <BackHeader title="新設備耗電評估" />
      <Text style={[t.type.body, { color: t.c.ink2 }]}>買電器前比一比：加上這台，每年電費多多少、貴一點的省電款幾年回本。</Text>
      <FormField label="家裡每月用電（度，選填）" value={baseText} onChangeText={setBaseText} onBlur={saveBase} onSubmitEditing={saveBase}
        keyboardType="number-pad" placeholder={`沒填以 ${POWER_BASE_DEFAULT} 度估算`} testID="power-base"
        hint="電費單兩個月一期，把「計費度數」除以 2；用電越多，新設備落在越貴的級距" />
      <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
        {YEARS.map((y) => (
          <Chip key={y} role="radio" label={`比 ${y} 年`} selected={prefs.years === y} onPress={() => update({ ...prefs, years: y })} testID={`power-years-${y}`} />
        ))}
      </View>

      {cmp.payback ? (
        <Card testID="power-payback">
          <Text style={[t.type.body, { color: t.c.ink }]}>
            {nameOf(cmp.payback.efficient)}比{nameOf(cmp.payback.cheaper)}貴，但每年省電費，約 {cmp.payback.years} 年回本
          </Text>
        </Card>
      ) : null}

      <SwipeGroup>
        {prefs.candidates.map((c, i) => {
          const r = cmp.rows[i];
          return (
            <SwipeRow key={c.id} id={c.id} onPress={() => edit(c)} testID={`power-item-${i}`}
              actions={[{ label: '編輯', icon: 'edit', onPress: () => edit(c) }, { label: '移除', icon: 'delete', onPress: () => remove(c.id) }]}>
              <View style={{ padding: t.space[3], gap: t.space[1] }}>
                <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'center', flexWrap: 'wrap' }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{c.name}</Text>
                  {cmp.leastPower === i ? <Badge label="最省電" tone="ok" /> : null}
                  {cmp.leastTotal === i ? <Badge label={`${prefs.years} 年最划算`} tone="ok" /> : null}
                </View>
                <Text style={[t.type.caption, { color: t.c.muted }]}>
                  {c.yearKwh != null ? `標章年耗電 ${c.yearKwh} 度` : `${c.watts} W・每天 ${c.hoursPerDay} 小時`}・{c.season === 'summer' ? '只有夏月' : '全年'}{c.price != null ? `・售價 ${formatNtd(c.price)}` : ''}
                </Text>
                <Text style={[t.type.body, { color: t.c.ink }]} testID={`power-year-${i}`}>每年多付約 {formatNtd(r.yearCost)}（{r.yearKwh.toLocaleString('en-US')} 度）</Text>
                <Text style={[t.type.caption, { color: t.c.ink2 }]}>
                  夏月每月 +{formatNtd(r.summerMonthCost)}{c.season === 'all' ? `・其他月份每月 +${formatNtd(r.otherMonthCost)}` : ''}
                </Text>
                {r.total != null ? <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`power-total-${i}`}>{prefs.years} 年總花費（售價＋電費）約 {formatNtd(r.total)}</Text> : null}
              </View>
            </SwipeRow>
          );
        })}
      </SwipeGroup>
      {!prefs.candidates.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>新增想買的設備；加兩台以上就能比較</Text> : null}
      <Button label="新增設備" icon="add" variant="secondary" onPress={() => { setErr(undefined); setDraft({ ...EMPTY }); }} testID="power-add" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        電價：{TAIPOWER_SOURCE}{TAIPOWER_CHECKED ? `（${TAIPOWER_CHECKED} 查證）` : '（尚未對照最新電價表）'}。夏月為 6～9 月；僅為估算，不含時間電價。只存在這台手機。
      </Text>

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
                hint="能源效率分級標示上的「年耗電量」；冷氣請選「只有夏月」" />
            )}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Chip role="radio" label="全年使用" selected={draft.season === 'all'} onPress={() => setDraft({ ...draft, season: 'all' })} testID="power-season-all" />
              <Chip role="radio" label="只有夏月（冷氣）" selected={draft.season === 'summer'} onPress={() => setDraft({ ...draft, season: 'summer' })} testID="power-season-summer" />
            </View>
            <FormField label="售價（元，選填）" value={draft.price} onChangeText={(v) => setDraft({ ...draft, price: v })} keyboardType="number-pad" error={err} testID="power-price" />
          </>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}
