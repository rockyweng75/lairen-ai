import { PAYMENT_METHODS, paymentName, todayTaipei } from '@home/shared';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Chip, DateField, FormField } from '../../../components';
import { persist } from '../../../data/persist';
import { useTheme } from '../../../theme';

/** 採購的日期、商店、付款方式、帳目歸屬：預設沿用上次，收合為一行 */
export interface PurchaseMetaValue {
  date: string;
  store: string;
  paymentMethod: string;
  personal: boolean;
}

const KEY = 'purchaseMeta';

/** 上次的付款方式、商店會記住；override（例如收據辨識結果）優先 */
export function usePurchaseMeta(override?: Partial<Pick<PurchaseMetaValue, 'date' | 'store'>> | null) {
  const [meta, setMeta] = useState<PurchaseMetaValue>({ date: override?.date ?? todayTaipei(), store: override?.store ?? '', paymentMethod: 'MobilePay', personal: false });
  useEffect(() => {
    persist.read<PurchaseMetaValue>(KEY).then((m) => m && setMeta({ ...m, date: override?.date ?? todayTaipei(), store: override?.store ?? m.store })).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const remember = (m: PurchaseMetaValue) => persist.write(KEY, m).catch(() => {});
  return { meta, setMeta, remember };
}

export function PurchaseMetaEditor({ value, onChange, collapsible = true }: { value: PurchaseMetaValue; onChange: (v: PurchaseMetaValue) => void; collapsible?: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(!collapsible);
  const set = (p: Partial<PurchaseMetaValue>) => onChange({ ...value, ...p });
  if (!open) {
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} testID="meta-expand" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
        <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]} numberOfLines={1}>
          {value.date.slice(5).replace('-', '/')}・{value.store || '未填商店'}・{paymentName(value.paymentMethod)}・{value.personal ? '個人' : '共用'}
        </Text>
        <Text style={[t.type.control, { color: t.accent }]}>修改</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: t.space[3] }}>
      <DateField label="購買日期" value={value.date} onChange={(v) => set({ date: v })} quick={false} />
      <FormField label="商店" value={value.store} onChangeText={(v) => set({ store: v })} placeholder="例：全聯" testID="meta-store" />
      <View style={{ gap: t.space[1] }}>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>付款方式</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {PAYMENT_METHODS.map((p) => <Chip key={p.key} role="radio" label={p.name} selected={value.paymentMethod === p.key} onPress={() => set({ paymentMethod: p.key })} />)}
        </View>
      </View>
      <View style={{ gap: t.space[1] }}>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>帳目歸屬</Text>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          <Chip role="radio" label="家庭共用" selected={!value.personal} onPress={() => set({ personal: false })} />
          <Chip role="radio" label="個人（只有我看得到）" selected={value.personal} onPress={() => set({ personal: true })} testID="meta-personal" />
        </View>
      </View>
    </View>
  );
}
