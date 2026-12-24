import { LEDGER_CATEGORIES, RECORD_LABEL, type RecordType } from '@home/shared';
import { Text, View } from 'react-native';
import { Chip, ConfirmCard, SegmentedControl, type ConfirmField } from '../components';
import { CARD_TITLE, cardEffects, type Card, type CardFields } from '../data/assistant';
import type { SyncState } from '../data/sync';
import { activeVehicles } from '../modules/vehicle/data';
import { goalViews } from '../modules/plans/data';
import { useTheme } from '../theme';

const VEHICLE_TYPES: RecordType[] = ['Fuel', 'Charge', 'Service', 'Repair', 'Parking'];

/** 確認卡的欄位（助手頁與 ＃107 來人面板共用） */
export function cardFields(card: Card, err?: { field: string; error: string }): ConfirmField[] {
  const f = card.fields;
  const e = (k: keyof CardFields) => (err?.field === k ? err.error : undefined);
  const v = (k: keyof CardFields) => String(f[k] ?? '');
  switch (card.kind) {
    case 'expiry':
      return [{ key: 'item', label: '物品', value: f.item, error: e('item') }, { key: 'date', label: '有效期限', value: f.date, error: e('date') }];
    case 'asset_event':
      return [
        { key: 'item', label: '設備', value: f.item, error: e('item') },
        { key: 'note', label: '內容', value: f.note, placeholder: '例：清洗濾網' },
        { key: 'amount', label: '費用 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount'), placeholder: '選填' },
        { key: 'date', label: '日期', value: f.date, error: e('date') },
      ];
    case 'entry': case 'billPaid':
      return [
        { key: 'title', label: card.kind === 'billPaid' ? '帳單' : '說明', value: v('title'), placeholder: '選填', error: e('title') },
        { key: 'amount', label: '金額 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount') ?? e('personal') },
        { key: 'date', label: '日期', value: f.date, error: e('date') },
      ];
    case 'vehicle':
      return [
        { key: 'vehicle', label: '車輛', value: v('vehicle'), error: e('vehicle') },
        { key: 'amount', label: '金額 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount') },
        { key: 'odometer', label: '里程 km', value: v('odometer'), keyboard: 'number-pad', error: e('odometer'), placeholder: f.recordType === 'Parking' ? '選填' : undefined },
        ...(f.recordType === 'Fuel' || f.recordType === 'Charge' ? [{ key: 'liters', label: f.recordType === 'Charge' ? '度數' : '公升', value: v('liters'), keyboard: 'decimal-pad' as const, placeholder: '選填', error: e('liters') }] : []),
        { key: 'date', label: '日期', value: f.date, error: e('date') },
      ];
    case 'plan':
      return [
        { key: 'title', label: '行程', value: v('title'), error: e('title') },
        { key: 'date', label: '日期', value: f.date, error: e('date') },
        { key: 'time', label: '時間', value: v('time'), placeholder: '整天（例：10:00）', error: e('time') },
      ];
    case 'shopping':
      return [
        { key: 'item', label: '品項', value: f.item, error: e('item') },
        { key: 'quantity', label: '數量', value: f.quantity, keyboard: 'decimal-pad', error: e('quantity') },
        { key: 'unit', label: '單位', value: f.unit, error: e('unit') },
      ];
    case 'anniversary':
      return [{ key: 'title', label: '名稱', value: v('title'), error: e('title') }, { key: 'date', label: '日期（每年）', value: f.date, error: e('date') }];
    case 'todo':
      return [{ key: 'title', label: '待辦', value: v('title'), error: e('title') }, { key: 'date', label: '到期日', value: f.date, error: e('date') }];
    case 'goalDeposit':
      return [
        { key: 'title', label: '目標', value: v('title'), error: e('title') },
        { key: 'amount', label: '金額 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount') },
        { key: 'date', label: '日期', value: f.date, error: e('date') },
      ];
    case 'goalCreate':
      return [
        { key: 'title', label: '目標名稱', value: v('title'), error: e('title') },
        { key: 'amount', label: '目標金額 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount') },
        { key: 'date', label: '目標日', value: f.date, error: e('date') },
      ];
    case 'meal':
      return [{ key: 'title', label: '內容', value: v('title'), error: e('title') }, { key: 'date', label: '日期', value: f.date, error: e('date') }];
    case 'billRemind':
      return [
        { key: 'title', label: '帳單', value: v('title'), error: e('title') },
        { key: 'amount', label: '金額 NT$', value: f.amount, keyboard: 'number-pad', placeholder: '選填', error: e('amount') },
        { key: 'date', label: '下次繳費日', value: f.date, error: e('date') },
      ];
    default: {
      const base: ConfirmField[] = [
        { key: 'item', label: '物品', value: f.item, error: e('item') },
        { key: 'quantity', label: '數量', value: f.quantity, keyboard: 'decimal-pad', error: e('quantity') },
        { key: 'unit', label: '單位', value: f.unit, error: e('unit') },
      ];
      if (card.kind !== 'purchase') return [...base, { key: 'date', label: card.kind === 'consume' ? '用完日' : '日期', value: f.date, error: e('date') }];
      return [...base, { key: 'amount', label: '金額 NT$', value: f.amount, keyboard: 'number-pad', error: e('amount') }, { key: 'store', label: '商店', value: f.store, placeholder: '選填' }, { key: 'date', label: '日期', value: f.date, error: e('date') }];
    }
  }
}

const cardName = (c: Card) => (c.kind === 'vehicle' ? RECORD_LABEL[c.fields.recordType ?? 'Fuel'] : ['entry', 'billPaid', 'plan', 'meal', 'billRemind', 'todo', 'goalDeposit', 'goalCreate', 'anniversary'].includes(c.kind) ? c.fields.title || '未填' : c.fields.item || '未填');

/** AI 確認卡（欄位、連動結果、類別切換）；寫入由呼叫端的 onConfirm 經 mutations 完成 */
export function AssistantCard({ card, sync, error, onChange, onConfirm, onCancel, onOpen, testID = 'ai-card' }: {
  card: Card;
  sync: SyncState;
  error?: { field: string; error: string };
  onChange: (card: Card, changedKey?: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onOpen?: () => void;
  testID?: string;
}) {
  const t = useTheme();
  const set = (p: Partial<CardFields>, key?: string) => onChange({ ...card, fields: { ...card.fields, ...p } }, key);
  const f = card.fields;
  let extra: React.ReactNode;
  if (card.kind === 'asset_event') {
    extra = <View style={{ paddingTop: t.space[2] }}><SegmentedControl value={f.eventType} onChange={(v) => set({ eventType: v })} options={[{ value: 'maintenance', label: '保養' }, { value: 'repair', label: '維修' }]} testID="ai-card-type" /></View>;
  } else if (card.kind === 'entry') {
    const type = f.entryType ?? 'Expense';
    extra = (
      <View style={{ paddingTop: t.space[2], gap: t.space[2] }}>
        <SegmentedControl value={type} onChange={(v) => set({ entryType: v, category: v === 'Income' ? 'otherInc' : 'other' })} options={[{ value: 'Expense', label: '支出' }, { value: 'Income', label: '收入' }]} testID="ai-card-entry-type" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {LEDGER_CATEGORIES.filter((c) => c.type === type).map((c) => <Chip key={c.key} label={c.name} selected={f.category === c.key} role="radio" onPress={() => set({ category: c.key })} testID={`ai-card-cat-${c.key}`} />)}
        </View>
        {f.personal ? <Text style={[t.type.caption, { color: t.c.muted }]}>記到個人帳（只有你看得到）</Text> : null}
      </View>
    );
  } else if (card.kind === 'vehicle') {
    const list = activeVehicles(sync);
    extra = (
      <View style={{ paddingTop: t.space[2], gap: t.space[2] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {VEHICLE_TYPES.map((k) => <Chip key={k} label={RECORD_LABEL[k]} selected={f.recordType === k} role="radio" onPress={() => set({ recordType: k })} testID={`ai-card-record-${k}`} />)}
        </View>
        {list.length > 1 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {list.map((x) => <Chip key={x.id} label={x.name} selected={f.vehicle === x.name} role="radio" onPress={() => set({ vehicle: x.name }, 'vehicle')} testID={`ai-card-vehicle-${x.name}`} />)}
          </View>
        ) : null}
      </View>
    );
  } else if (card.kind === 'goalDeposit') {
    const goals = goalViews(sync, f.date).goals;
    extra = goals.length > 1 ? (
      <View style={{ paddingTop: t.space[2], flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {goals.map((g) => <Chip key={g.id} label={g.name} selected={f.title === g.name} role="radio" onPress={() => set({ title: g.name }, 'title')} testID={`ai-card-goal-${g.name}`} />)}
      </View>
    ) : null;
  } else if (card.kind === 'billRemind') {
    // 每月／每兩個月／每年＝固定支出（#81）；不重複＝待辦
    extra = <View style={{ paddingTop: t.space[2] }}><SegmentedControl value={f.repeat ?? 'Monthly'} onChange={(v) => set({ repeat: v })} options={[{ value: 'None', label: '一次' }, { value: 'Monthly', label: '每月' }, { value: 'BiMonthly', label: '每兩個月' }, { value: 'Yearly', label: '每年' }]} testID="ai-card-repeat" /></View>;
  } else if (card.kind === 'plan' || card.kind === 'todo') {
    extra = <View style={{ paddingTop: t.space[2] }}><SegmentedControl value={f.repeat ?? 'None'} onChange={(v) => set({ repeat: v })} options={[{ value: 'None', label: '不重複' }, { value: 'Weekly', label: '每週' }, { value: 'Monthly', label: '每月' }, { value: 'Yearly', label: '每年' }]} testID="ai-card-repeat" /></View>;
  }
  return (
    <ConfirmCard
      testID={testID}
      title={`${CARD_TITLE[card.kind]}・${cardName(card)}`}
      state={card.state}
      fields={cardFields(card, error)}
      effects={cardEffects(sync, card)}
      extra={extra}
      onChange={(k, val) => set({ [k]: val } as Partial<CardFields>, k)}
      onConfirm={onConfirm}
      onCancel={onCancel}
      result={card.result ? { text: card.result.text, linkLabel: resultLabel(card.result.href) } : undefined}
      onOpen={card.result ? onOpen : undefined}
    />
  );
}

export const resultLabel = (href: string) =>
  href.startsWith('/asset') ? '查看設備' : href.startsWith('/purchase') ? '查看這次採購' : href.startsWith('/ledger') ? '查看家計簿' : href.startsWith('/vehicle') ? '查看車輛' : href.startsWith('/plans') ? '查看家庭計劃' : href.startsWith('/shopping') ? '查看採購清單' : '查看物品';
