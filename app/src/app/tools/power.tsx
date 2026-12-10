import { estimatePower, formatNtd, isSummerMonth, TAIPOWER_CHECKED, TAIPOWER_SOURCE, todayTaipei, type Appliance } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BackHeader, BottomSheet, Button, Card, Chip, FormField, Screen, SwipeGroup, SwipeRow, useToast } from '../../components';
import { itemViews } from '../../data/inventory';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import * as Crypto from 'expo-crypto';
import { loadPowerPrefs, savePowerPrefs, type PowerPrefs } from '../../features/tools/store';
import { useTheme } from '../../theme';

const num = (s: string) => (s.trim() === '' ? null : Number(s));

/**
 * 電費試算（#65 §7）：設備的功率存在設備資料（家人共用，選填）；每天使用時數與沒建成設備的電器只存這台手機。
 * 依台電住宅累進電價（夏月 6～9 月）估算每月電費，列出最耗電的設備。
 */
export default function ToolPower() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const [prefs, setPrefs] = useState<PowerPrefs>({ hours: {}, extra: [] });
  const [summer, setSummer] = useState(isSummerMonth(Number(todayTaipei().slice(5, 7))));
  const [watts, setWatts] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', watts: '', hours: '' });
  const [err, setErr] = useState<string>();
  useEffect(() => { void loadPowerPrefs().then(setPrefs); }, []);
  const assets = useMemo(() => itemViews(sync).filter((i) => i.asset && i.asset.status === 'InUse'), [sync]);
  const update = (p: PowerPrefs) => { setPrefs(p); void savePowerPrefs(p); };

  const list: Appliance[] = [
    ...assets.map((a) => ({ id: a.asset!.id, name: a.name, watts: a.asset!.powerW ?? 0, hoursPerDay: prefs.hours[a.asset!.id] ?? 0 })),
    ...prefs.extra,
  ];
  const est = estimatePower(list, summer ? 7 : 1);

  const saveWatts = (assetId: string) => {
    const raw = watts[assetId];
    if (raw == null) return;
    const w = num(raw);
    const m = mutations.setAssetPower(assetId, w);
    if (typeof m === 'string') { toast.show({ message: m }); return; }
    mutate(m);
    setWatts((x) => { const { [assetId]: _, ...rest } = x; return rest; });
  };
  const addExtra = () => {
    const w = Number(draft.watts), h = Number(draft.hours);
    if (!draft.name.trim()) return setErr('請輸入名稱');
    if (!(w > 0 && w <= 20000)) return setErr('功率需介於 1～20000 W');
    if (!(h > 0 && h <= 24)) return setErr('每天時數需介於 0～24');
    update({ ...prefs, extra: [...prefs.extra, { id: Crypto.randomUUID(), name: draft.name.trim(), watts: w, hoursPerDay: h }] });
    setAdding(false);
    setDraft({ name: '', watts: '', hours: '' });
  };
  const removeExtra = (id: string) => {
    const prev = prefs;
    update({ ...prefs, extra: prefs.extra.filter((x) => x.id !== id) });
    toast.show({ message: '已移除電器', onUndo: async () => update(prev) });
  };

  return (
    <Screen>
      <BackHeader title="電費試算" />
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Chip role="radio" label="夏月（6～9 月）" selected={summer} onPress={() => setSummer(true)} testID="power-summer" />
        <Chip role="radio" label="非夏月" selected={!summer} onPress={() => setSummer(false)} testID="power-winter" />
      </View>
      <Card style={{ gap: t.space[1] }} testID="power-summary">
        <Text style={[t.type.caption, { color: t.c.muted }]}>每月約</Text>
        <Text style={[t.type.title, { color: t.c.ink }]} testID="power-bill">{formatNtd(est.bill)}</Text>
        <Text style={[t.type.body, { color: t.c.ink2 }]} testID="power-kwh">{est.totalKwh.toLocaleString('en-US')} 度（30 天）</Text>
        {est.rows.slice(0, 3).map((r) => (
          <Text key={r.id} style={[t.type.caption, { color: t.c.ink2 }]}>{r.name}：{r.kwh} 度・約 {formatNtd(r.cost)}（{Math.round(r.share * 100)}%）</Text>
        ))}
        {!est.rows.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>填寫下面設備的功率與每天使用時數，就會算出電費</Text> : null}
      </Card>

      {assets.length ? <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>設備</Text> : null}
      {assets.map((a) => {
        const id = a.asset!.id;
        return (
          <Card key={id} style={{ gap: t.space[2] }} testID={`power-asset-${id}`}>
            <Text style={[t.type.body, { color: t.c.ink }]}>{a.name}</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <View style={{ flex: 1 }}>
                <FormField label="功率（W，家人共用）" value={watts[id] ?? (a.asset!.powerW != null ? String(a.asset!.powerW) : '')} onChangeText={(v) => setWatts((x) => ({ ...x, [id]: v }))}
                  onBlur={() => saveWatts(id)} onSubmitEditing={() => saveWatts(id)} keyboardType="number-pad" testID={`power-watts-${id}`} />
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="每天幾小時（這台手機）" value={prefs.hours[id] != null ? String(prefs.hours[id]) : ''} keyboardType="decimal-pad" testID={`power-hours-${id}`}
                  onChangeText={(v) => { const h = num(v); const { [id]: _, ...rest } = prefs.hours; update({ ...prefs, hours: h != null && h >= 0 ? { ...rest, [id]: Math.min(24, h) } : rest }); }} />
              </View>
            </View>
          </Card>
        );
      })}

      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>其他電器</Text>
      <SwipeGroup>
        {prefs.extra.map((x) => (
          <SwipeRow key={x.id} id={x.id} actions={[{ label: '移除', icon: 'delete', onPress: () => removeExtra(x.id) }]} testID={`power-extra-${x.id}`}>
            <View style={{ padding: t.space[3] }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>{x.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{x.watts} W・每天 {x.hoursPerDay} 小時</Text>
            </View>
          </SwipeRow>
        ))}
      </SwipeGroup>
      <Button label="新增電器" icon="add" variant="secondary" onPress={() => { setErr(undefined); setAdding(true); }} testID="power-add" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        電價：{TAIPOWER_SOURCE}{TAIPOWER_CHECKED ? `（${TAIPOWER_CHECKED} 查證）` : '（尚未對照最新電價表）'}。僅為估算，實際以台電帳單為準；不含時間電價與基本費。
      </Text>

      <BottomSheet visible={adding} onClose={() => setAdding(false)} title="新增電器" testID="power-sheet"
        footer={<Button label="新增" block onPress={addExtra} testID="power-extra-save" />}>
        <FormField label="名稱" value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder="例：電暖器" testID="power-extra-name" />
        <FormField label="功率（W）" value={draft.watts} onChangeText={(v) => setDraft({ ...draft, watts: v })} keyboardType="number-pad" testID="power-extra-watts" />
        <FormField label="每天幾小時" value={draft.hours} onChangeText={(v) => setDraft({ ...draft, hours: v })} keyboardType="decimal-pad" error={err} testID="power-extra-hours" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>只存在這台手機，不會同步給家人。</Text>
      </BottomSheet>
    </Screen>
  );
}
