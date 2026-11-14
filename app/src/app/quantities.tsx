import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BackHeader, Button, Card, EmptyState, Notice, Screen, Stepper, useToast } from '../components';
import { api, ApiError } from '../data/api';
import { itemViews } from '../data/inventory';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

/** 快速填數量：以 ＋／－ 填寫，儲存時建立入庫批次；安全存量預設為目前數量的一半 */
export default function Quantities() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, pull } = useSession();
  const items = useMemo(() => itemViews(sync).filter((i) => i.trackingType === 'Consumable' && i.stock === 0), [sync]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filled = Object.values(qty).filter((v) => v > 0).length;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/onboarding/quantities', { items: Object.entries(qty).filter(([, v]) => v > 0).map(([itemId, quantity]) => ({ itemId, quantity })) });
      await pull();
      toast.show({ aboveNav: true, message: `已填寫 ${filled} 項物品的數量` });
      if (router.canGoBack()) router.back();
      else router.replace('/home');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '儲存失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={items.length ? <Button label={filled ? `儲存 ${filled} 項` : '儲存'} block disabled={!filled} loading={busy} onPress={save} testID="qty-save" /> : undefined}>
      <BackHeader title="填寫目前數量" />
      <Text style={[t.type.body, { color: t.c.ink2 }]}>大概的數量就好，安全存量會先設成一半，低於時提醒你補貨。</Text>
      {error ? <Notice text={error} /> : null}
      {!items.length ? <EmptyState text="沒有數量為 0 的物品，都填好了。" /> : null}
      {items.map((i) => (
        <Card key={i.id} testID={`qty-${i.name}`} style={{ flexDirection: 'row', alignItems: 'center', padding: t.space[3] }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{i.name}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>以「{i.baseUnit}」計</Text>
          </View>
          <Stepper value={qty[i.id] ?? 0} onChange={(v) => setQty((q) => ({ ...q, [i.id]: v }))} testID={`qty-${i.name}`} />
        </Card>
      ))}
    </Screen>
  );
}
