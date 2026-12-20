import type { RecallHit } from '@home/shared';
import { Linking, Text, View } from 'react-native';
import { BottomSheet, Button, Notice, useToast } from '../../../components';
import { itemViews } from '../../inventory/data';
import { setRecallIgnored } from '../data';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';
import { useState } from 'react';

/**
 * 回收警示（#49）：顯示原公告；不自動改庫存——使用者按「丟棄」才寫入（提示列可復原），
 * 或按「不是這個」記住（只存在裝置）。
 */
export function RecallSheet({ hit, onClose }: { hit: RecallHit | null; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const [error, setError] = useState<string | null>(null);
  if (!hit) return <BottomSheet visible={false} onClose={onClose} title=""><View /></BottomSheet>;
  const item = itemViews(sync).find((i) => i.id === hit.itemId);
  const key = `${hit.notice.id}:${hit.itemId}`;

  const discard = () => {
    if (!item || item.stock <= 0) { setError('這個物品目前沒有庫存'); return; }
    const m = mutations.transaction(sync, item, { type: 'Discard', quantity: item.stock, unit: item.baseUnit, reason: '回收警示' });
    if (typeof m === 'string') { setError(m); return; }
    mutate(m);
    onClose();
    const undo = { label: '復原丟棄', ops: m.ops.filter((o) => o.kind === 'create').map((o) => ({ entity: o.entity, entityId: o.entityId, kind: 'delete' as const })) };
    toast.show({ message: `已丟棄「${item.name}」${item.stock} ${item.baseUnit}`, onUndo: async () => mutate(undo) });
  };
  const ignore = async () => {
    await setRecallIgnored(key, true);
    onClose();
    toast.show({ message: `已記住：「${hit.itemName}」不是這則公告`, onUndo: async () => { await setRecallIgnored(key, false); } });
  };

  return (
    <BottomSheet visible onClose={onClose} title={`「${hit.itemName}」可能在回收名單`} testID="recall-sheet"
      footer={
        <View style={{ gap: t.space[2] }}>
          <Button label={item && item.stock > 0 ? `丟棄全部 ${item.stock} ${item.baseUnit}` : '丟棄'} variant="danger" block onPress={discard} testID="recall-discard" />
          <Button label="不是這個" variant="secondary" size="md" block onPress={() => void ignore()} testID="recall-ignore" />
        </View>
      }>
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{hit.notice.title}</Text>
      {hit.notice.content ? <Text style={[t.type.body, { color: t.c.ink2 }]}>{hit.notice.content}</Text> : null}
      <Text style={[t.type.caption, { color: t.c.muted }]}>食藥署{hit.notice.date ? ` ${hit.notice.date}` : ''}・依{hit.by === 'barcode' ? '條碼' : '品名'}比對，可能誤判，請看原公告確認品牌與批號。比對只在這支手機上做。</Text>
      {hit.notice.url ? <Button label="看原公告" icon="open" variant="outline" size="sm" onPress={() => void Linking.openURL(hit.notice.url!)} testID="recall-open" /> : null}
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
