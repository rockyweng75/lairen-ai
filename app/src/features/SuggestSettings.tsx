import { SUGGEST_DAILY_LIMITS, SUGGEST_KIND_LABEL, SUGGEST_KINDS, type SuggestKind, type SuggestPrefs } from '@home/shared';
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Button, Card, Chip, FormField, SegmentedControl, useToast } from '../components';
import { DEFAULT_SUGGEST_PREFS, loadSuggestPrefs, onSuggestPrefs, saveSuggestPrefs } from '../data/suggest';
import { useTheme } from '../theme';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** ＃109 主動建議設定：只存在這台裝置（不同步）；每類顯示／推播、每日上限、勿擾時段 */
export function SuggestSettings() {
  const t = useTheme();
  const toast = useToast();
  const [p, setP] = useState<SuggestPrefs>(DEFAULT_SUGGEST_PREFS);
  const [from, setFrom] = useState(DEFAULT_SUGGEST_PREFS.quietFrom ?? '22:00');
  const [to, setTo] = useState(DEFAULT_SUGGEST_PREFS.quietTo ?? '07:00');
  const [error, setError] = useState<string>();
  useEffect(() => {
    void loadSuggestPrefs().then((v) => { setP(v); setFrom(v.quietFrom ?? '22:00'); setTo(v.quietTo ?? '07:00'); });
    return onSuggestPrefs(setP);
  }, []);
  const save = (next: SuggestPrefs, message: string) => { setP(next); void saveSuggestPrefs(next); toast.show({ message }); };
  const toggleShow = (k: SuggestKind, on: boolean) => save({ ...p, muted: on ? p.muted.filter((x) => x !== k) : [...p.muted, k] }, on ? `已恢復「${SUGGEST_KIND_LABEL[k]}」建議` : `已關閉「${SUGGEST_KIND_LABEL[k]}」建議`);
  const togglePush = (k: SuggestKind) => {
    const on = !p.pushKinds.includes(k);
    save({ ...p, pushKinds: on ? [...p.pushKinds, k] : p.pushKinds.filter((x) => x !== k) }, on ? `「${SUGGEST_KIND_LABEL[k]}」建議會推播` : `「${SUGGEST_KIND_LABEL[k]}」建議不推播`);
  };
  const quietOn = p.quietFrom != null;
  const saveQuiet = () => {
    if (!HHMM.test(from) || !HHMM.test(to)) return setError('時間格式應為 HH:MM');
    setError(undefined);
    save({ ...p, quietFrom: from, quietTo: to }, '已儲存建議的勿擾時段');
  };

  return (
    <Card style={{ gap: t.space[3] }} testID="ss-card">
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>主動建議（只存在這台裝置）</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>今天頁與「來人」面板會依資料給一鍵處理的建議（最多 3 張）。建議只在手機上產生，不會送出資料。</Text>
      {SUGGEST_KINDS.map((k) => {
        const shown = !p.muted.includes(k);
        return (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Switch value={shown} onValueChange={(v) => toggleShow(k, v)} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel={`顯示${SUGGEST_KIND_LABEL[k]}建議`} testID={`ss-show-${k}`} />
            <Text style={[t.type.control, { color: shown ? t.c.ink : t.c.muted, flex: 1 }]}>{SUGGEST_KIND_LABEL[k]}</Text>
            {p.push && shown ? <Chip label="推播" icon="bell" selected={p.pushKinds.includes(k)} onPress={() => togglePush(k)} testID={`ss-push-${k}`} /> : null}
          </View>
        );
      })}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Switch value={p.push} onValueChange={(v) => save({ ...p, push: v }, v ? '已開啟建議推播' : '已關閉建議推播')} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="推播建議" testID="ss-push" />
        <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]}>推播建議（通知中心已推播的不重複）</Text>
      </View>
      {p.push ? (
        <>
          <Text style={[t.type.control, { color: t.c.ink2 }]}>每天最多推播</Text>
          <SegmentedControl value={String(p.dailyLimit)} onChange={(v) => save({ ...p, dailyLimit: Number(v) }, `每天最多推播 ${v} 則建議`)} options={SUGGEST_DAILY_LIMITS.map((n) => ({ value: String(n), label: `${n} 則` }))} testID="ss-limit" />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Switch value={quietOn} onValueChange={(v) => save({ ...p, quietFrom: v ? from : null, quietTo: v ? to : null }, v ? '已開啟建議的勿擾時段' : '已關閉建議的勿擾時段')} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="建議勿擾時段" testID="ss-quiet" />
            <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]}>勿擾時段（延到結束再推）</Text>
          </View>
          {quietOn ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[2] }}>
              <View style={{ flex: 1 }}><FormField label="開始" value={from} onChangeText={setFrom} placeholder="22:00" maxLength={5} error={error} testID="ss-from" /></View>
              <View style={{ flex: 1 }}><FormField label="結束" value={to} onChangeText={setTo} placeholder="07:00" maxLength={5} testID="ss-to" /></View>
              <Button label="儲存" size="sm" variant="outline" onPress={saveQuiet} testID="ss-quiet-save" />
            </View>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
