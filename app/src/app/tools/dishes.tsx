import { BUILTIN_DISHES, DISH_AI_SYSTEM, DISH_CAT_LABEL, DISH_CATS, DISH_TAGS, isSeasoning, parseDishAi, type Dish, type DishCat, type Ingredient } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BackHeader, BottomSheet, Button, Chip, DashedAction, EmptyState, FormField, Screen, Stepper, SwipeGroup, SwipeRow, useToast } from '../../components';
import { myDishes } from '../../modules/plans/dishes';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { useTextModel } from '../../features/useTextModel';
import { useTheme } from '../../theme';

interface IngDraft { name: string; qty: string; unit: string; seasoning: boolean }
interface Draft { existing: Dish | null; from: string | null; name: string; cat: DishCat; serves: number; tags: string[]; ing: IngDraft[]; ai: boolean }

const toDraft = (d: Dish | null, copy = false): Draft => ({
  existing: copy ? null : d,
  from: copy && d ? d.id : d?.from ?? null,
  name: d?.name ?? '', cat: d?.cat ?? 'main', serves: d?.serves ?? 3, tags: d ? [...d.tags] : [],
  ing: d ? d.ingredients.map((i) => ({ name: i.name, qty: String(i.qty), unit: i.unit, seasoning: isSeasoning(i) })) : [{ name: '', qty: '', unit: '', seasoning: false }],
  ai: !copy && !!d?.ai,
});

/**
 * 我的菜色（#65 §1）：從家常菜庫複製或自建，材料可改（含是否調味料）；家庭共用資料，寫入走 mutations，刪除可復原。
 */
export default function ToolDishes() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const mine = useMemo(() => myDishes(sync), [sync]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const model = useTextModel();
  const [asking, setAsking] = useState(false);
  const builtin = BUILTIN_DISHES.filter((d) => !q.trim() || d.name.includes(q.trim()) || d.ingredients.some((i) => i.name.includes(q.trim())));

  const open = (d: Draft) => { setErr(undefined); setDraft(d); };
  const save = () => {
    if (!draft) return;
    const ingredients: Ingredient[] = draft.ing.filter((i) => i.name.trim() || i.qty.trim()).map((i) => ({ name: i.name, qty: Number(i.qty), unit: i.unit, seasoning: i.seasoning }));
    const m = mutations.saveDish(draft.existing, { name: draft.name, cat: draft.cat, serves: draft.serves, tags: draft.tags, ingredients, from: draft.from, ai: draft.ai });
    if (typeof m === 'string') return setErr(m);
    mutate(m);
    setDraft(null);
    toast.show({ message: draft.existing ? `已更新「${draft.name.trim()}」` : `已加入我的菜色「${draft.name.trim()}」`, onUndo: async () => mutate(m.undo) });
  };
  const remove = (d: Dish) => {
    mutate(mutations.deleteDish(d.id));
    toast.show({ message: `已刪除「${d.name}」`, onUndo: async () => mutate(mutations.restoreDish(d.id)) });
  };
  /** AI 產生材料：只送菜名；結果填進表單，使用者確認後按儲存才寫入 */
  const generate = async () => {
    if (!draft || !draft.name.trim()) return setErr('先輸入菜名');
    setAsking(true);
    setErr(undefined);
    try {
      const r = await model.ask(DISH_AI_SYSTEM, draft.name.trim());
      const d = parseDishAi(r.text, draft.name);
      if (!d) return setErr('AI 的回覆看不懂，請再試一次或自己填');
      setDraft({ ...draft, cat: d.cat, serves: d.serves, tags: d.tags, ing: d.ingredients.map((i) => ({ name: i.name, qty: String(i.qty), unit: i.unit, seasoning: isSeasoning(i) })), ai: true });
    } catch (e) {
      setErr(`AI 產生失敗：${(e as Error).message}`);
    } finally {
      setAsking(false);
    }
  };
  const setIng = (i: number, patch: Partial<IngDraft>) => draft && setDraft({ ...draft, ing: draft.ing.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <Screen>
      <BackHeader title="我的菜色" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>家人共用。從家常菜複製後可以改材料與份量，轉盤會用你的版本。</Text>
      <SwipeGroup>
        {mine.map((d) => (
          <SwipeRow key={d.id} id={d.id} onPress={() => open(toDraft(d))} testID={`dish-${d.name}`}
            actions={[{ label: '編輯', icon: 'edit', onPress: () => open(toDraft(d)) }, { label: '刪除', icon: 'delete', onPress: () => remove(d) }]}>
            <View style={{ padding: t.space[3], gap: 2 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>{d.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{DISH_CAT_LABEL[d.cat]}・{d.serves} 人份・{d.ingredients.map((i) => i.name).join('、')}{d.ai ? '・AI 產生' : ''}</Text>
            </View>
          </SwipeRow>
        ))}
      </SwipeGroup>
      {!mine.length ? <EmptyState icon="dining" text="還沒有我的菜色。例：阿嬤的滷肉。可以自己新增，或從家常菜複製後改材料。" testID="dish-empty" /> : null}
      {/* issue 241：新增入口統一用虛線主色按鈕 */}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <DashedAction label="新增菜色" onPress={() => open(toDraft(null))} testID="dish-new" style={{ flex: 1 }} />
        <DashedAction label="從家常菜複製" icon="add" onPress={() => { setQ(''); setPicking(true); }} testID="dish-copy" style={{ flex: 1 }} />
      </View>

      <BottomSheet visible={picking} onClose={() => setPicking(false)} title="從家常菜複製" testID="dish-pick-sheet">
        <FormField label="搜尋菜名或材料" value={q} onChangeText={setQ} placeholder="例：番茄" testID="dish-pick-q" />
        <View style={{ gap: t.space[1] }}>
          {builtin.slice(0, 40).map((d) => (
            <Pressable key={d.id} accessibilityRole="button" onPress={() => { setPicking(false); open(toDraft(d, true)); }} style={{ paddingVertical: t.space[2] }} testID={`dish-pick-${d.name}`}>
              <Text style={[t.type.body, { color: t.c.ink }]}>{d.name}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{DISH_CAT_LABEL[d.cat]}・{d.ingredients.map((i) => i.name).join('、')}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>

      <BottomSheet visible={!!draft} onClose={() => setDraft(null)} title={draft?.existing ? '編輯菜色' : '新增菜色'} testID="dish-sheet"
        footer={<Button label="儲存" block onPress={save} testID="dish-save" />}>
        {draft ? (
          <View style={{ gap: t.space[3] }}>
            <FormField label="菜名" value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder="例：阿嬤的滷肉" testID="dish-name" />
            {model.available && !draft.from ? (
              <View style={{ gap: t.space[1] }}>
                <Button label={asking ? 'AI 產生中…' : `用 AI 產生材料（${model.label}）`} icon="sync" variant="outline" size="sm" disabled={asking} onPress={() => void generate()} testID="dish-ai" />
                <Text style={[t.type.micro, { color: t.c.muted }]}>只送出菜名。產生後請確認材料，按「儲存」才會寫入。</Text>
              </View>
            ) : null}
            {draft.ai ? <Text style={[t.type.caption, { color: t.c.cautionStrong }]} testID="dish-ai-note">AI 產生的材料，請確認數量與單位</Text> : null}
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              {DISH_CATS.map((c) => <Chip key={c} role="radio" label={DISH_CAT_LABEL[c]} selected={draft.cat === c} onPress={() => setDraft({ ...draft, cat: c })} testID={`dish-cat-${c}`} />)}
            </View>
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              {DISH_TAGS.map((g) => <Chip key={g} label={g} selected={draft.tags.includes(g)} onPress={() => setDraft({ ...draft, tags: draft.tags.includes(g) ? draft.tags.filter((x) => x !== g) : [...draft.tags, g] })} testID={`dish-tag-${g}`} />)}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>份量</Text>
              <Stepper value={draft.serves} min={1} unit="人份" onChange={(v) => setDraft({ ...draft, serves: Math.min(12, v) })} testID="dish-serves" />
            </View>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>材料</Text>
            {draft.ing.map((i, idx) => (
              <View key={idx} style={{ gap: t.space[1] }}>
                <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                  <View style={{ flex: 2 }}><FormField label="名稱" value={i.name} onChangeText={(v) => setIng(idx, { name: v })} testID={`dish-ing-name-${idx}`} /></View>
                  <View style={{ flex: 1 }}><FormField label="數量" value={i.qty} onChangeText={(v) => setIng(idx, { qty: v })} keyboardType="decimal-pad" testID={`dish-ing-qty-${idx}`} /></View>
                  <View style={{ flex: 1 }}><FormField label="單位" value={i.unit} onChangeText={(v) => setIng(idx, { unit: v })} testID={`dish-ing-unit-${idx}`} /></View>
                </View>
                <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                  <Chip label="調味料（視為有）" selected={i.seasoning} onPress={() => setIng(idx, { seasoning: !i.seasoning })} testID={`dish-ing-season-${idx}`} />
                  {draft.ing.length > 1 ? <Chip label="移除" onPress={() => setDraft({ ...draft, ing: draft.ing.filter((_, j) => j !== idx) })} testID={`dish-ing-remove-${idx}`} /> : null}
                </View>
              </View>
            ))}
            <Button label="加材料" icon="add" variant="outline" size="sm" onPress={() => setDraft({ ...draft, ing: [...draft.ing, { name: '', qty: '', unit: '', seasoning: false }] })} testID="dish-ing-add" />
            {err ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="dish-error">{err}</Text> : null}
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}
