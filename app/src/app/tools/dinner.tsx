import { checkIngredients, DISH_CAT_LABEL, DISH_CATS, dishAllowed, dishWeight, frequentEateries, pickWeighted, recipeSearchUrl, todayTaipei, type Dish, type IngCheck } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, FormField, Screen, useToast, Toggle } from '../../components';
import { allDishes, expiringNames, stockItems } from '../../modules/plans/dishes';
import { portionsFor } from '../../modules/plans/meals';
import { isModuleOn } from '../../data/modules';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { liveRows } from '../../data/sync';
import { loadDinner, saveDinner, type DinnerPrefs, type DinnerSource } from '../../features/tools/store';
import { useModuleVisible } from '../../features/ModuleLock';
import { useTheme } from '../../theme';

type Pick = { kind: 'dish'; dish: Dish } | { kind: 'eatout'; name: string; count: number };
const SOURCE_LABEL: Record<DinnerSource, string> = { builtin: '家常菜', mine: '我的菜色', eatout: '外食常去' };
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/**
 * 晚餐轉盤（#65 §1）：候選來源可切換（家常菜、我的菜色、外食常去）；快到期食材加權、最近 7 天抽過降權、可排除（存在裝置）。
 * 抽中後對照庫存：缺的加採購、煮好了用掉材料（確認數量後寫入，可復原）、看作法只開外部搜尋連結。
 */
export default function ToolDinner() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { sync, mutate } = useSession();
  const today = todayTaipei();
  const [dp, setDp] = useState<DinnerPrefs | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [rolling, setRolling] = useState<string | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'shop' | 'cook'; rows: Array<IngCheck & { qty: string }> } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => { void loadDinner().then(setDp); return () => { if (timer.current) clearInterval(timer.current); }; }, []);
  const update = (v: DinnerPrefs) => { setDp(v); void saveDinner(v); };

  // 倉管上鎖或未開啟：不讀庫存與到期日；家計簿上鎖：不列外食常去
  const visible = useModuleVisible();
  const invOk = isModuleOn(sync, 'inventory') && visible('inventory');
  const ledgerOk = visible('ledger');
  const items = useMemo(() => (invOk ? stockItems(sync) : []), [sync, invOk]);
  const expiring = useMemo(() => expiringNames(items, today), [items, today]);
  const dishes = useMemo(() => allDishes(sync), [sync]);
  const eatout = useMemo(() => !ledgerOk ? [] : frequentEateries(liveRows<{ date?: string; category?: string; note?: string; type?: string; ownerUserId?: string | null; sealed?: string }>(sync, 'entry')
    .filter((e) => !e.sealed && !e.ownerUserId && e.date && e.category).map((e) => ({ date: e.date!, category: e.category!, note: e.note ?? '', type: e.type })), today), [sync, today, ledgerOk]);
  const people = useMemo(() => (isModuleOn(sync, 'plans') ? portionsFor(sync, today) : 0), [sync, today]);

  const recent = (dp?.recent ?? []).filter((r) => r.date >= new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10)).map((r) => r.name);
  const pool: Array<{ p: Pick; w: number; label: string }> = useMemo(() => {
    if (!dp) return [];
    const out: Array<{ p: Pick; w: number; label: string }> = [];
    const add = (list: Dish[]) => { for (const d of list) if (dishAllowed(d, dp.prefs)) out.push({ p: { kind: 'dish', dish: d }, w: dishWeight(d, expiring, recent), label: d.name }); };
    if (dp.sources.includes('mine')) add(dishes.mine);
    if (dp.sources.includes('builtin')) add(dishes.builtin);
    if (dp.sources.includes('eatout')) for (const e of eatout) out.push({ p: { kind: 'eatout', ...e }, w: recent.includes(e.name) ? 0.2 : 1, label: e.name });
    return out;
  }, [dp, dishes, eatout, expiring, recent.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const spin = () => {
    if (!dp || !pool.length) return;
    const idx = pickWeighted(pool.map((x) => x.w), Math.random());
    if (idx < 0) return;
    if (timer.current) clearInterval(timer.current);
    let n = 0;
    setPick(null);
    timer.current = setInterval(() => {
      n += 1;
      setRolling(pool[Math.floor(Math.random() * pool.length)].label);
      if (n >= 12) {
        clearInterval(timer.current!);
        timer.current = null;
        setRolling(null);
        const chosen = pool[idx];
        setPick(chosen.p);
        update({ ...dp, recent: [...dp.recent, { name: chosen.label, date: today }] });
      }
    }, 80);
  };

  const dish = pick?.kind === 'dish' ? pick.dish : null;
  const servings = people > 0 ? people : dish?.serves ?? 1;
  const checks = useMemo(() => (dish ? checkIngredients(dish, items, servings) : []), [dish, items, servings]);
  const missing = checks.filter((c) => c.status === 'none' || c.status === 'short');
  const usable = checks.filter((c) => c.item && c.item.stock > 0 && (c.status === 'have' || c.status === 'short' || c.status === 'unknown'));

  const doConfirm = () => {
    if (!confirm || !dish) return;
    if (confirm.kind === 'shop') {
      const m = mutations.dinnerShopping(sync, dish.name, confirm.rows.map((r) => ({ itemId: r.item?.id ?? null, name: r.item?.name ?? r.ingredient.name, quantity: Number(r.qty), unit: r.ingredient.unit })));
      if (typeof m === 'string') return toast.show({ message: m });
      mutate(m);
      setConfirm(null);
      toast.show({ message: `已加入採購清單 ${m.ops.length} 項`, onUndo: async () => mutate(m.undo) });
    } else {
      const m = mutations.cookDish(sync, dish.name, confirm.rows.map((r) => ({ itemId: r.item!.id, quantity: Number(r.qty), unit: r.ingredient.unit })));
      if (typeof m === 'string') return toast.show({ message: m });
      mutate(m);
      setConfirm(null);
      toast.show({ message: `已用掉 ${confirm.rows.filter((r) => Number(r.qty) > 0).length} 樣材料`, onUndo: async () => mutate(mutations.undoTransaction(sync, m.txId)) });
    }
  };

  const statusText = (c: IngCheck) => {
    const unit = c.ingredient.unit;
    switch (c.status) {
      case 'seasoning': return { label: '調味料', tone: 'neutral' as const };
      case 'have': return { label: `有${c.item!.nearestExpiry ? `・${c.item!.nearestExpiry.slice(5).replace('-', '/')} 到期` : ''}`, tone: 'ok' as const };
      case 'unknown': return { label: '有（單位不同）', tone: 'ok' as const };
      case 'short': return { label: `不夠，缺 ${fmt(c.missing)} ${unit}`, tone: 'warning' as const };
      default: return { label: '沒有', tone: 'danger' as const };
    }
  };

  if (!dp) return <Screen><BackHeader title="晚餐轉盤" /></Screen>;
  return (
    <Screen>
      <BackHeader title="晚餐轉盤" actions={<Button label="偏好" size="sm" variant="outline" onPress={() => setPrefsOpen(true)} testID="dinner-prefs" />} />
      <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
        {(['builtin', 'mine', 'eatout'] as const).map((s) => (
          <Chip key={s} label={SOURCE_LABEL[s]} selected={dp.sources.includes(s)} testID={`dinner-src-${s}`}
            onPress={() => { const next = dp.sources.includes(s) ? dp.sources.filter((x) => x !== s) : [...dp.sources, s]; update({ ...dp, sources: next.length ? next : [s] }); }} />
        ))}
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]} testID="dinner-pool">
        {pool.length} 個候選{expiring.length ? `・快到期：${expiring.slice(0, 4).join('、')}（會優先抽到）` : ''}{dp.sources.includes('eatout') && !eatout.length ? '・家計簿餐飲類近 90 天還沒有常去的店' : ''}
      </Text>

      <Card style={{ alignItems: 'center', gap: t.space[2], paddingVertical: t.space[5] }} testID="dinner-wheel">
        <Text style={[t.type.title, { color: rolling ? t.c.muted : t.c.ink }]} testID="dinner-pick">{rolling ?? (pick ? (pick.kind === 'dish' ? pick.dish.name : pick.name) : '今晚吃什麼？')}</Text>
        {pick?.kind === 'dish' ? <Text style={[t.type.caption, { color: t.c.muted }]}>{DISH_CAT_LABEL[pick.dish.cat]}{pick.dish.tags.length ? `・${pick.dish.tags.join('・')}` : ''}{pick.dish.id.startsWith('builtin:') ? '' : '・我的菜色'}</Text> : null}
        {pick?.kind === 'eatout' ? <Text style={[t.type.caption, { color: t.c.muted }]}>外食常去・近 90 天 {pick.count} 次</Text> : null}
        <Button label={pick ? '再轉一次' : '轉！'} icon="sync" onPress={spin} disabled={!pool.length || !!rolling} testID="dinner-spin" />
        {!pool.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>沒有符合的候選，調整來源或偏好</Text> : null}
      </Card>

      {dish ? (
        <Card style={{ gap: t.space[2] }} testID="dinner-ingredients">
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>材料（{servings} 人份{people > 0 ? '・依今晚用餐人數' : ''}）</Text>
          {checks.map((c, i) => {
            const st = statusText(c);
            return (
              <View key={`${c.ingredient.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }} testID={`dinner-ing-${c.ingredient.name}`}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{c.ingredient.name} {fmt(c.need)} {c.ingredient.unit}{c.item && c.item.name !== c.ingredient.name ? `（${c.item.name}）` : ''}</Text>
                {invOk ? <Badge label={st.label} tone={st.tone} /> : null}
              </View>
            );
          })}
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {invOk && missing.length ? <Button label={`缺的加採購（${missing.length}）`} icon="add" variant="secondary" onPress={() => setConfirm({ kind: 'shop', rows: missing.map((c) => ({ ...c, qty: fmt(c.missing) })) })} testID="dinner-shop" /> : null}
            {invOk && usable.length ? <Button label="煮好了，用掉材料" icon="check" variant="secondary" onPress={() => setConfirm({ kind: 'cook', rows: usable.map((c) => ({ ...c, qty: fmt(c.status === 'short' ? c.need - c.missing : c.need) })) })} testID="dinner-cook" /> : null}
            <Button label="看作法" icon="open" variant="outline" onPress={() => void Linking.openURL(recipeSearchUrl(dish.name)).catch(() => 0)} testID="dinner-recipe" />
          </View>
          {!invOk ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="dinner-inv-locked">居家倉管已上鎖或未開啟，不對照庫存</Text> : null}
          <Text style={[t.type.micro, { color: t.c.muted }]}>看作法會開啟愛料理的搜尋結果；App 不抓取也不儲存網站內容。調味料預設視為家裡有。</Text>
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
        <Button label="剩食料理" icon="dining" variant="outline" onPress={() => router.push('/tools/leftovers' as never)} testID="dinner-leftovers" />
        <Button label="我的菜色" icon="edit" variant="outline" onPress={() => router.push('/tools/dishes' as never)} testID="dinner-mine" />
      </View>

      <BottomSheet visible={!!confirm} onClose={() => setConfirm(null)} title={confirm?.kind === 'shop' ? '加入採購清單' : '用掉材料'} testID="dinner-confirm"
        footer={<Button label={confirm?.kind === 'shop' ? '加入採購' : '扣庫存'} block onPress={doConfirm} testID="dinner-confirm-save" />}>
        {confirm ? (
          <View style={{ gap: t.space[2] }}>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{confirm.kind === 'shop' ? '確認要買的數量；已在採購清單上的會略過。' : '確認要扣的數量（可改，填 0 不扣），從最早到期的批次扣。'}</Text>
            {confirm.rows.map((r, i) => (
              <View key={`${r.ingredient.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{r.item?.name ?? r.ingredient.name}</Text>
                <View style={{ width: 96 }}>
                  <FormField label={r.ingredient.unit} value={r.qty} keyboardType="decimal-pad" testID={`dinner-qty-${r.ingredient.name}`}
                    onChangeText={(v) => setConfirm({ ...confirm, rows: confirm.rows.map((x, j) => (j === i ? { ...x, qty: v } : x)) })} />
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={prefsOpen} onClose={() => setPrefsOpen(false)} title="轉盤偏好" testID="dinner-prefs-sheet" footer={<Button label="完成" block onPress={() => setPrefsOpen(false)} testID="dinner-prefs-done" />}>
        <View style={{ gap: t.space[3] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>分類</Text>
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            {DISH_CATS.map((c) => (
              <Chip key={c} label={DISH_CAT_LABEL[c]} selected={dp.prefs.cats.includes(c)} testID={`dinner-cat-${c}`}
                onPress={() => { const next = dp.prefs.cats.includes(c) ? dp.prefs.cats.filter((x) => x !== c) : [...dp.prefs.cats, c]; update({ ...dp, prefs: { ...dp.prefs, cats: next.length ? next : [c] } }); }} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>只抽素食</Text>
            <Toggle value={dp.prefs.vegetarian} onValueChange={(v) => update({ ...dp, prefs: { ...dp.prefs, vegetarian: v } })} accessibilityLabel="只抽素食" testID="dinner-veg" />
          </View>
          <FormField label="不吃（用頓號分開）" value={dp.prefs.exclude.join('、')} placeholder="例：牛、辣" testID="dinner-exclude"
            onChangeText={(v) => update({ ...dp, prefs: { ...dp.prefs, exclude: v.split(/[、,，\s]+/).filter(Boolean).slice(0, 20) } })} />
          <Text style={[t.type.caption, { color: t.c.muted }]}>只存在這台手機。菜名、標籤或材料含這些字就不會抽到。</Text>
        </View>
      </BottomSheet>
    </Screen>
  );
}
