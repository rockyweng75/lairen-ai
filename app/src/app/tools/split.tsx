import { formatNtd, splitBill, todayTaipei, type SplitMode } from '@home/shared';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BackHeader, BottomSheet, Button, Card, Chip, FormField, Notice, Screen, SegmentedControl, useToast } from '../../components';
import { isModuleOn } from '../../data/modules';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

const MODES: Array<{ value: SplitMode; label: string }> = [{ value: 'equal', label: '平均' }, { value: 'ratio', label: '依比例' }, { value: 'each', label: '各付各的' }];
const who = (i: number) => (i === 0 ? '我們（付款）' : `第 ${i + 1} 位`);

/** 分帳（#65 §5）：份額都是整數、加總等於總額，零頭由付款的人吸收；可把我們的份額（或整筆＋代墊備註）記進家計簿 */
export default function ToolSplit() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const [mode, setMode] = useState<SplitMode>('equal');
  const [total, setTotal] = useState('');
  const [people, setPeople] = useState('2');
  const [vals, setVals] = useState<string[]>(['1', '1']);
  const [roundTo, setRoundTo] = useState<1 | 10>(1);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [whole, setWhole] = useState(false);
  const ledgerOn = isModuleOn(sync, 'ledger');
  const nums = vals.map((v) => Number(v) || 0);
  const res = useMemo(() => splitBill({ total: Number(total) || 0, mode, people: Number(people) || 0, weights: nums, amounts: nums, roundTo }), [total, mode, people, vals.join(), roundTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const shares = 'shares' in res ? res.shares : null;
  const sum = Math.round(Number(total) || 0);

  const changeMode = (m: SplitMode) => { setMode(m); setVals(m === 'each' ? ['', ''] : ['1', '1']); };
  const setVal = (i: number, v: string) => setVals((xs) => xs.map((x, j) => (j === i ? v : x)));
  const record = () => {
    if (!shares) return;
    const mine = shares[0], label = note.trim() || '分帳';
    const amount = whole ? sum : mine;
    const memo = whole ? `${label}（總額 ${formatNtd(sum)}，代墊 ${formatNtd(sum - mine)}）` : `${label}（總額 ${formatNtd(sum)}，${shares.length} 人分）`;
    const m = mutations.addEntry({ type: 'Expense', amount, date: todayTaipei(), category: 'dining', paymentMethod: 'Cash', note: memo, source: 'Manual', sourceRefId: null }, null);
    if (typeof m === 'string') { toast.show({ message: m }); return; }
    mutate(m);
    setConfirm(false);
    const id = m.ids!.id;
    toast.show({ message: `已記一筆 ${formatNtd(amount)}`, onUndo: async () => mutate(mutations.deleteEntry(id)) });
  };

  return (
    <Screen>
      <BackHeader title="分帳" />
      <SegmentedControl value={mode} options={MODES} onChange={changeMode} testID="split-mode" />
      <FormField label="總額（元）" value={total} onChangeText={setTotal} keyboardType="number-pad" testID="split-total" />
      {mode === 'equal' ? (
        <FormField label="人數" value={people} onChangeText={setPeople} keyboardType="number-pad" testID="split-people" />
      ) : (
        <Card style={{ gap: t.space[2] }}>
          {vals.map((v, i) => (
            <FormField key={i} label={`${who(i)}${mode === 'ratio' ? '的比例' : '的金額'}`} value={v} onChangeText={(x) => setVal(i, x)} keyboardType="decimal-pad" testID={`split-val-${i}`} />
          ))}
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            {vals.length < 20 ? <Button label="加一位" icon="add" size="sm" variant="secondary" onPress={() => setVals((xs) => [...xs, mode === 'each' ? '' : '1'])} testID="split-add" /> : null}
            {vals.length > 2 ? <Button label="移除最後一位" size="sm" variant="secondary" onPress={() => setVals((xs) => xs.slice(0, -1))} testID="split-remove" /> : null}
          </View>
        </Card>
      )}
      {mode !== 'each' ? (
        <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'center' }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>取整到</Text>
          <Chip role="radio" label="1 元" selected={roundTo === 1} onPress={() => setRoundTo(1)} testID="split-round-1" />
          <Chip role="radio" label="10 元" selected={roundTo === 10} onPress={() => setRoundTo(10)} testID="split-round-10" />
        </View>
      ) : null}
      {sum > 0 && 'error' in res ? <Notice text={res.error} testID="split-error" /> : null}
      {shares ? (
        <Card style={{ gap: t.space[1] }} testID="split-result">
          {shares.map((s, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>{who(i)}</Text>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID={`split-share-${i}`}>{formatNtd(s)}</Text>
            </View>
          ))}
          {mode !== 'each' ? <Text style={[t.type.caption, { color: t.c.muted }]}>零頭由付款的人吸收</Text> : null}
        </Card>
      ) : null}
      {ledgerOn && shares ? <Button label="記進家計簿" icon="wallet" variant="outline" onPress={() => setConfirm(true)} testID="split-record" /> : null}

      <BottomSheet visible={confirm} onClose={() => setConfirm(false)} title="記進家計簿" testID="split-sheet"
        footer={<Button label={`記一筆 ${formatNtd(whole ? sum : shares?.[0] ?? 0)}`} block onPress={record} testID="split-save" />}>
        <SegmentedControl value={whole ? 'whole' : 'mine'} options={[{ value: 'mine', label: '只記我們這份' }, { value: 'whole', label: '整筆＋代墊備註' }]} onChange={(v) => setWhole(v === 'whole')} testID="split-whole" />
        <FormField label="備註" value={note} onChangeText={setNote} placeholder="例：聚餐" testID="split-note" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>記在共用帳「餐飲」，之後可在家計簿修改分類與付款方式。</Text>
      </BottomSheet>
    </Screen>
  );
}
