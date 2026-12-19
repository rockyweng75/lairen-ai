import { addDays, formatQuantity } from '@home/shared';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, DateField, isIsoDate, useToast } from '../../../components';
import { formatDate } from '../../../components/DateField';
import { homeSummary } from '../data';
import { EXPIRY_QUICK_DAYS, fillExpiries } from '../quick';
import { useSession } from '../../../data/session';
import { useToday } from '../../../data/today';
import { useTheme } from '../../../theme';
import { ItemIcon } from '../../../components/ItemIcon';

/**
 * 一次補效期（#62）：列出所有效期待補的批次，每列 +3／+7／+14 天／自訂，
 * 最上面「全部」可一次套用；按「儲存 N 筆」一次寫入（同一 Mutation、同一 operationId），可復原。
 */
export function BatchExpirySheet({ visible, onClose, aboveNav }: { visible: boolean; onClose: () => void; aboveNav?: boolean }) {
  const t = useTheme();
  const toast = useToast();
  const today = useToday();
  const { sync, mutate } = useSession();
  const rows = useMemo(() => (visible ? homeSummary(sync, today).expiryMissing : []), [visible, sync, today]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<string | null>(null);
  const [customDate, setCustomDate] = useState('');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (visible) { setPicked({}); setCustom(null); setError(undefined); }
  }, [visible]);

  const count = Object.keys(picked).length;
  const pickAll = (days: number) => setPicked(Object.fromEntries(rows.map((r) => [r.batch.id, addDays(today, days)])));
  const save = () => {
    const m = fillExpiries(sync, Object.entries(picked).map(([batchId, date]) => ({ batchId, date })));
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ aboveNav, message: `已補上 ${count} 筆效期`, onUndo: async () => mutate(m.revert) });
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={`一次補效期・${rows.length} 件`} testID="batch-expiry"
      footer={<Button label={count ? `儲存 ${count} 筆` : '儲存'} block disabled={!count} onPress={save} testID="batch-expiry-save" />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space[2] }}>
        <Text style={[t.type.control, { color: t.c.ink2 }]}>全部</Text>
        {EXPIRY_QUICK_DAYS.map((d) => <Chip key={d} label={`+${d} 天`} onPress={() => pickAll(d)} testID={`batch-expiry-all-${d}`} />)}
      </View>
      {rows.map(({ batch, item }) => {
        const v = picked[batch.id];
        return (
          <View key={batch.id} style={{ gap: t.space[2], paddingVertical: t.space[2], borderTopWidth: 1, borderTopColor: t.c.divider }} testID={`batch-expiry-row-${item.name}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
              <ItemIcon item={item} size={32} />
              <View style={{ flex: 1 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{item.name}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{formatQuantity(batch.remaining, item.baseUnit, item.conversions)}・入庫 {batch.createdAt.slice(5, 10).replace('-', '/')}</Text>
              </View>
              <Text style={[t.type.control, { color: v ? t.accent : t.c.muted }]} testID={`batch-expiry-value-${item.name}`}>{v ? formatDate(v) : '未填'}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
              {EXPIRY_QUICK_DAYS.map((d) => (
                <Chip key={d} role="radio" label={`+${d} 天`} selected={v === addDays(today, d)} onPress={() => setPicked((p) => ({ ...p, [batch.id]: addDays(today, d) }))} testID={`batch-expiry-${item.name}-${d}`} />
              ))}
              <Chip role="radio" label="自訂" selected={!!v && !EXPIRY_QUICK_DAYS.some((d) => v === addDays(today, d))} onPress={() => { setCustom(batch.id); setCustomDate(v ?? ''); }} testID={`batch-expiry-${item.name}-custom`} />
            </View>
            {custom === batch.id ? (
              <View style={{ gap: t.space[2] }}>
                <DateField label="有效期限" value={customDate} onChange={(x) => { setCustomDate(x); setError(undefined); }} error={error} testID={`batch-expiry-${item.name}-date`} />
                <Button label="套用" size="sm" variant="outline" onPress={() => {
                  if (!isIsoDate(customDate)) return setError('請輸入正確的日期，例如 2027-06-01');
                  setPicked((p) => ({ ...p, [batch.id]: customDate }));
                  setCustom(null);
                }} testID={`batch-expiry-${item.name}-apply`} />
              </View>
            ) : null}
          </View>
        );
      })}
      {error && !custom ? <Text style={[t.type.caption, { color: t.c.danger }]}>{error}</Text> : null}
      <Text style={[t.type.caption, { color: t.c.muted }]}>沒選的維持未填；物品頁也可以單筆補效期。</Text>
    </BottomSheet>
  );
}
