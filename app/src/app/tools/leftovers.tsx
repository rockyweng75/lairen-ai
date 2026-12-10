import { DISH_CAT_LABEL, leftoverDishes, todayTaipei } from '@home/shared';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { BackHeader, Card, EmptyState, Screen } from '../../components';
import { allDishes, expiringNames, stockItems } from '../../data/dishes';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

/**
 * 剩食料理（#65 §3）：列出 7 天內到期的食材，從家常菜庫與我的菜色找能用到最多的菜（純規則，不送線上模型）。
 */
export default function ToolLeftovers() {
  const t = useTheme();
  const { sync } = useSession();
  const today = todayTaipei();
  const items = useMemo(() => stockItems(sync), [sync]);
  const expiring = useMemo(() => expiringNames(items, today), [items, today]);
  const list = useMemo(() => {
    const d = allDishes(sync);
    return leftoverDishes([...d.mine, ...d.builtin], expiring, items);
  }, [sync, expiring, items]);
  const expiryOf = new Map(items.map((i) => [i.name, i.nearestExpiry]));

  return (
    <Screen>
      <BackHeader title="剩食料理" />
      {!expiring.length ? (
        <EmptyState icon="dining" text="沒有快到期的食材。物品有設定到期日時，7 天內到期的會列在這裡，並推薦用得到的菜。" actionIcon={null} testID="leftovers-empty" />
      ) : (
        <>
          <Card style={{ gap: t.space[1] }} testID="leftovers-expiring">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>7 天內到期</Text>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>{expiring.map((n) => `${n}（${(expiryOf.get(n) ?? '').slice(5).replace('-', '/')}）`).join('、')}</Text>
          </Card>
          {list.map(({ dish, uses, missing }) => (
            <Card key={dish.id} style={{ gap: t.space[1] }} testID={`leftover-${dish.name}`}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space[2] }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{dish.name}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{DISH_CAT_LABEL[dish.cat]}{dish.id.startsWith('builtin:') ? '' : '・我的菜色'}</Text>
              </View>
              <Text style={[t.type.caption, { color: t.c.inventoryStrong }]}>用到：{uses.join('、')}</Text>
              <Text style={[t.type.caption, { color: missing.length ? t.c.ink2 : t.c.muted }]}>{missing.length ? `還缺：${missing.join('、')}` : '材料都有'}</Text>
            </Card>
          ))}
          {!list.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>家常菜庫與我的菜色裡沒有用得到這些食材的菜，可以到「我的菜色」新增。</Text> : null}
        </>
      )}
    </Screen>
  );
}
