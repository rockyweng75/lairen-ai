import { formatNtd, LEDGER_CATEGORIES, ledgerCategory, PAYMENT_METHODS, paymentName, type EntryType } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Chip, DateField, FormField, isIsoDate, SegmentedControl, useToast } from '../components';
import { formatDate } from '../components/DateField';
import { entryViews, type EntryFields } from '../modules/ledger/data';
import { mutations } from '../data/mutations';
import { persist } from '../data/persist';
import { applyAmountKey, DEFAULT_LAST_ENTRY, loadLastEntry, recentEntries, saveLastEntry, type LastEntry } from '../modules/inventory/quick';
import { useSession } from '../data/session';
import { useToday } from '../data/today';
import { useTheme } from '../theme';
import { Icon, type IconName } from '../components/Icon';
import { LEDGER_ICON, PAY_ICON } from './icons';

const KEYS = ['1', '2', '3', 'del', '4', '5', '6', 'save', '7', '8', '9', 'date', '0', 'note'] as const;

/**
 * 快速記帳（#62）：家計簿「＋」與今天頁「記帳」共用。
 * 開啟即在金額（自訂數字鍵，不叫出系統鍵盤）；分類、付款方式、共用／個人記住上次（只存在這台裝置）；
 * 最近 5 筆一鍵帶入；日期預設今天，點「今天 ▾」才展開；說明點「備註」才展開。
 */
export function QuickEntrySheet({ visible, onClose, aboveNav, defaultPersonal }: { visible: boolean; onClose: () => void; aboveNav?: boolean; defaultPersonal?: boolean }) {
  const t = useTheme();
  const toast = useToast();
  const today = useToday();
  const { sync, mutate, me, openPersonal, sealPersonal } = useSession();
  const [last, setLast] = useState<LastEntry>(DEFAULT_LAST_ENTRY);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today);
  const [showDate, setShowDate] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showCats, setShowCats] = useState(false);
  const [error, setError] = useState<string>();
  const recent = useMemo(() => (visible ? recentEntries(entryViews(sync, me?.id ?? null, openPersonal)) : []), [visible, sync, me, openPersonal]);

  // 每次打開：清空金額、日期回到今天、讀回上次的設定
  useEffect(() => {
    if (!visible) return;
    setAmount(''); setNote(''); setDate(today); setShowDate(false); setShowNote(false); setShowMore(false); setShowCats(false); setError(undefined);
    let alive = true;
    loadLastEntry(persist).then((v) => alive && setLast(defaultPersonal === undefined ? v : { ...v, personal: defaultPersonal }));
    return () => { alive = false; };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const setType = (type: EntryType) => setLast({ ...last, type, category: type === 'Income' ? 'salary' : 'dining' });
  const cats = LEDGER_CATEGORIES.filter((c) => c.type === last.type);
  // 精簡：目前選的排第一，再補到 4 個；「更多…」展開全部
  const shortCats = [ledgerCategory(last.category, last.type), ...cats.filter((c) => c.key !== last.category)].slice(0, 4);

  const save = () => {
    const n = Number(amount);
    if (!(n > 0)) return setError('請輸入金額');
    if (!isIsoDate(date)) return setError('日期格式不正確');
    const fields: EntryFields = { type: last.type, amount: n, date, category: last.category, paymentMethod: last.paymentMethod, note: note.trim(), source: 'Manual', sourceRefId: null };
    const owner = last.personal ? me?.id ?? null : null;
    const m = mutations.addEntry(fields, owner, sealPersonal);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    void saveLastEntry(persist, last);
    const id = m.ids!.id;
    toast.show({ aboveNav, message: `已記一筆 ${ledgerCategory(last.category, last.type).name} ${formatNtd(n)}`, onUndo: async () => mutate(mutations.deleteEntry(id)) });
    onClose();
  };

  const press = (k: (typeof KEYS)[number]) => {
    setError(undefined);
    if (k === 'save') return save();
    if (k === 'date') return setShowDate((v) => !v);
    if (k === 'note') return setShowNote((v) => !v);
    setAmount((a) => applyAmountKey(a, k === 'del' ? '⌫' : k));
  };

  const keyLabel = (k: (typeof KEYS)[number]) => (k === 'save' ? '儲存' : k === 'date' ? (date === today ? '今天' : formatDate(date)) : k === 'note' ? '備註' : k);
  const keyIcon = (k: (typeof KEYS)[number]): IconName | undefined => (k === 'date' ? (showDate ? 'chevronUp' : 'chevronDown') : k === 'note' && note ? 'check' : undefined);
  const settings = `${last.type === 'Income' ? '收入' : '支出'}・${last.personal ? '個人' : '家庭共用'}・${paymentName(last.paymentMethod)}`;

  return (
    <BottomSheet visible={visible} onClose={onClose} title="記一筆" testID="quick-entry">
      <Pressable accessibilityRole="button" accessibilityLabel={`設定：${settings}，點一下修改`} onPress={() => setShowMore((v) => !v)} hitSlop={6} testID="quick-entry-settings">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={[t.type.caption, { color: t.c.muted }]}>{settings}</Text>
          <Icon name={showMore ? 'chevronUp' : 'chevronDown'} size={14} color={t.c.muted} />
        </View>
      </Pressable>
      {showMore ? (
        <View style={{ gap: t.space[2] }}>
          <SegmentedControl value={last.type} onChange={setType} options={[{ value: 'Expense', label: '支出' }, { value: 'Income', label: '收入' }]} testID="quick-entry-type" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
            {PAYMENT_METHODS.map((p) => <Chip key={p.key} role="radio" icon={PAY_ICON[p.key]} label={p.name} selected={last.paymentMethod === p.key} onPress={() => setLast({ ...last, paymentMethod: p.key })} testID={`quick-entry-pay-${p.key}`} />)}
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[2] }} accessibilityRole="radiogroup">
            <Chip role="radio" label="家庭共用" selected={!last.personal} onPress={() => setLast({ ...last, personal: false })} testID="quick-entry-shared" />
            <Chip role="radio" label="個人（只有我看得到）" selected={last.personal} onPress={() => setLast({ ...last, personal: true })} testID="quick-entry-personal" />
          </View>
        </View>
      ) : null}
      {recent.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {recent.map((r, i) => (
            <Chip key={`${r.label}-${i}`} label={r.label} onPress={() => { setLast({ ...last, type: r.type, category: r.category }); setAmount(String(r.amount)); setNote(r.note); setError(undefined); }} testID={`quick-entry-recent-${i}`} />
          ))}
        </View>
      ) : null}
      <View accessible accessibilityLabel={`金額 ${amount ? formatNtd(Number(amount)) : '未輸入'}`} style={{ borderBottomWidth: 2, borderBottomColor: error ? t.c.danger : t.accent, paddingBottom: 4 }}>
        <Text testID="quick-entry-amount" style={[t.type.display, { color: amount ? t.c.ink : t.c.muted, textAlign: 'right' }]}>{amount ? formatNtd(Number(amount)) : 'NT$ 0'}</Text>
      </View>
      {error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="quick-entry-error">{error}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
        {(showCats ? cats : shortCats).map((c) => <Chip key={c.key} role="radio" icon={LEDGER_ICON[c.key]} label={c.name} selected={last.category === c.key} onPress={() => setLast({ ...last, category: c.key })} testID={`quick-entry-cat-${c.key}`} />)}
        {!showCats && cats.length > shortCats.length ? <Chip label="更多…" onPress={() => setShowCats(true)} testID="quick-entry-cat-more" /> : null}
      </View>
      {showNote ? <FormField label="說明" value={note} onChangeText={setNote} placeholder="例：家庭晚餐" testID="quick-entry-note" /> : null}
      {showDate ? <DateField label="日期" value={date} onChange={setDate} testID="quick-entry-date" /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {/* 4 欄：數字 3 欄＋右側「刪除一位／儲存」；儲存佔三列高 */}
        <View style={{ flex: 3, flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {KEYS.filter((k) => k !== 'del' && k !== 'save').map((k) => (
            <Key key={k} label={keyLabel(k)} icon={keyIcon(k)} onPress={() => press(k)} testID={`key-${k}`} small={k === 'date' || k === 'note'} />
          ))}
        </View>
        <View style={{ flex: 1, gap: t.space[2] }}>
          <Key label="" icon="backspace" a11y="刪除一位" onPress={() => press('del')} testID="key-del" full />
          <Key label="儲存" onPress={() => press('save')} testID="key-save" full primary tall />
        </View>
      </View>
    </BottomSheet>
  );
}

function Key({ label, icon, onPress, testID, small, full, primary, tall, a11y }: { label: string; icon?: IconName; onPress: () => void; testID: string; small?: boolean; full?: boolean; primary?: boolean; tall?: boolean; a11y?: string }) {
  const t = useTheme();
  const h = t.size.touch + 4;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      testID={testID}
      style={{
        width: full ? '100%' : '31%', flexGrow: full ? 0 : 1, height: tall ? h * 3 + t.space[2] * 2 : h,
        borderRadius: t.radius.md, alignItems: 'center', justifyContent: 'center',
        backgroundColor: primary ? t.accent : t.c.surfaceSubtle, flexDirection: 'row', gap: 2,
      }}
    >
      {label ? <Text style={[small ? t.type.control : t.type.bodyStrong, { color: primary ? t.c.onAccent : t.c.ink }]} numberOfLines={1}>{label}</Text> : null}
      {icon ? <Icon name={icon} size={small ? 16 : 22} color={primary ? t.c.onAccent : t.c.ink} /> : null}
    </Pressable>
  );
}
