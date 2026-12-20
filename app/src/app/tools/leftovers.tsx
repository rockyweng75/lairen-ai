import { DISH_CAT_LABEL, LEFTOVER_AI_SYSTEM, leftoverAiInput, leftoverDishes, parseLeftoverAi, recipeSearchUrl, todayTaipei } from '@home/shared';
import { useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { BackHeader, Button, Card, EmptyState, Screen } from '../../components';
import { allDishes, expiringNames, stockItems } from '../../modules/plans/dishes';
import { useSession } from '../../data/session';
import { useTextModel } from '../../features/useTextModel';
import { isModuleOn } from '../../data/modules';
import { useModuleVisible } from '../../features/ModuleLock';
import { useTheme } from '../../theme';

/**
 * 剩食料理（#65 §3）：列出 7 天內到期的食材，從家常菜庫與我的菜色找能用到最多的菜（純規則）；
 * 有 AI 時可「問 AI」，只送食材名稱（data-model §8），建議只顯示、不寫入。
 */
export default function ToolLeftovers() {
  const t = useTheme();
  const { sync } = useSession();
  const today = todayTaipei();
  // 倉管上鎖或未開啟：不讀庫存，也不會送食材名稱給 AI
  const visible = useModuleVisible();
  const invOk = isModuleOn(sync, 'inventory') && visible('inventory');
  const items = useMemo(() => (invOk ? stockItems(sync) : []), [sync, invOk]);
  const expiring = useMemo(() => expiringNames(items, today), [items, today]);
  const list = useMemo(() => {
    const d = allDishes(sync);
    return leftoverDishes([...d.mine, ...d.builtin], expiring, items);
  }, [sync, expiring, items]);
  const expiryOf = new Map(items.map((i) => [i.name, i.nearestExpiry]));
  const model = useTextModel();
  const [ai, setAi] = useState<{ busy: boolean; list: Array<{ name: string; uses: string[] }> | null; error: string | null }>({ busy: false, list: null, error: null });
  const askAi = async () => {
    setAi({ busy: true, list: null, error: null });
    try {
      const r = await model.ask(LEFTOVER_AI_SYSTEM, leftoverAiInput(expiring));
      const list = parseLeftoverAi(r.text, expiring);
      setAi({ busy: false, list, error: list ? null : 'AI 的回覆看不懂，請再試一次' });
    } catch (e) {
      setAi({ busy: false, list: null, error: `問 AI 失敗：${(e as Error).message}` });
    }
  };

  return (
    <Screen>
      <BackHeader title="剩食料理" />
      {!invOk ? (
        <EmptyState icon="dining" text="居家倉管已上鎖或未開啟。解鎖後才會列出快到期的食材。" actionIcon={null} testID="leftovers-locked" />
      ) : !expiring.length ? (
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
          {model.available ? (
            <Card style={{ gap: t.space[2] }} testID="leftovers-ai">
              <Button label={ai.busy ? '問 AI 中…' : `問 AI（${model.label}）`} icon="sync" variant="outline" disabled={ai.busy} onPress={() => void askAi()} testID="leftovers-ai-ask" />
              <Text style={[t.type.micro, { color: t.c.muted }]}>只送出食材名稱，不含數量與到期日。</Text>
              {ai.error ? <Text style={[t.type.caption, { color: t.c.danger }]}>{ai.error}</Text> : null}
              {(ai.list ?? []).map((d) => (
                <Pressable key={d.name} accessibilityRole="link" onPress={() => void Linking.openURL(recipeSearchUrl(d.name)).catch(() => 0)} testID={`leftovers-ai-${d.name}`}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>{d.name}　<Text style={{ color: t.accent }}>看作法 ↗</Text></Text>
                  {d.uses.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>用到：{d.uses.join('、')}・AI 建議</Text> : <Text style={[t.type.caption, { color: t.c.muted }]}>AI 建議</Text>}
                </Pressable>
              ))}
            </Card>
          ) : null}
          {!list.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>家常菜庫與我的菜色裡沒有用得到這些食材的菜，可以到「我的菜色」新增。</Text> : null}
        </>
      )}
    </Screen>
  );
}
