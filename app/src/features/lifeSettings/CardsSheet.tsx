import { type LifeCategoryState, LIFE_CARDS, categoriesOf, lifeCategoryMeta, moveCategory, toggleCategory,  LIFE_TIP_GROUPS, lifeCardOn, lifeCards, mainLifeCards, moveLifeCard, toggleLifeCard, type LifeCardId, type LifeSettings } from '@home/shared';
import { Fragment } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BottomSheet, Button, Chip } from '../../components';
import { Icon } from '../../components/Icon';
import { useTheme } from '../../theme';

const META = new Map(LIFE_CARDS.map((c) => [c.id, c]));

/**
 * 自訂今天頁：每張卡片可開關、上移下移（附屬的逐 3 小時、空品只能開關）；「和你家有關」可關掉不想看的提醒。
 * 改了立即生效（存在這台裝置）。
 */
export function CardsSheet({ visible, settings, tdx, onClose, onSave }: { visible: boolean; settings: LifeSettings; tdx: boolean; onClose: () => void; onSave: (next: LifeSettings) => void }) {
  const t = useTheme();
  const cards = lifeCards(settings.cards);
  const cats = categoriesOf(settings, tdx);
  const main = mainLifeCards(cards);
  const hidden = new Set(settings.hiddenTips ?? []);
  const set = (next: Partial<LifeSettings>) => onSave({ ...settings, ...next });

  const row = (id: LifeCardId, i: number | null) => {
    const m = META.get(id)!;
    const on = cards.find((c) => c.id === id)?.on ?? false;
    const child = i === null;
    const parentOff = child && m.partOf ? !lifeCardOn(cards, m.partOf) : false;
    return (
      <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch, paddingLeft: child ? t.space[5] : 0, opacity: parentOff ? 0.5 : 1 }} testID={`card-row-${id}`}>
        <View style={{ flex: 1 }}>
          <Text style={[child ? t.type.control : t.type.body, { color: t.c.ink }]}>{m.label}</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>{m.desc}</Text>
        </View>
        {!child ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={`上移「${m.label}」`} disabled={i === 0} onPress={() => set({ cards: moveLifeCard(cards, id, -1) })} hitSlop={6} testID={`card-up-${id}`}
              style={{ padding: t.space[2], borderRadius: t.radius.pill, opacity: i === 0 ? 0.3 : 1 }}>
              <Icon name="moveUp" size={18} color={t.c.ink2} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`下移「${m.label}」`} disabled={i === main.length - 1} onPress={() => set({ cards: moveLifeCard(cards, id, 1) })} hitSlop={6} testID={`card-down-${id}`}
              style={{ padding: t.space[2], borderRadius: t.radius.pill, opacity: i === main.length - 1 ? 0.3 : 1 }}>
              <Icon name="moveDown" size={18} color={t.c.ink2} />
            </Pressable>
          </>
        ) : null}
        <Switch value={on} disabled={parentOff} onValueChange={(v) => set({ cards: toggleLifeCard(cards, id, v) })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel={`顯示「${m.label}」`} testID={`card-on-${id}`} />
      </View>
    );
  };

  // issue 64 分類：關掉的分類不顯示分頁、不請求資料；需要金鑰的先鎖住
  const catRow = (c: LifeCategoryState, i: number) => {
    const m = lifeCategoryMeta(c.id);
    return (
      <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }} testID={`cat-row-${c.id}`}>
        <View style={{ flex: 1 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>{m.label}</Text>
          {c.locked ? (
            <Pressable accessibilityRole="link" onPress={() => { onClose(); router.push('/life/settings' as never); }} testID={`cat-locked-${c.id}`}>
              <Text style={[t.type.caption, { color: t.accent }]}>需要 TDX 金鑰・到「資料來源」填寫後才能開</Text>
            </Pressable>
          ) : <Text style={[t.type.caption, { color: t.c.muted }]}>{m.desc}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`上移「${m.label}」`} disabled={i === 0} onPress={() => set({ categories: moveCategory(cats, c.id, -1) })} hitSlop={6} testID={`cat-up-${c.id}`}
          style={{ padding: t.space[2], borderRadius: t.radius.pill, opacity: i === 0 ? 0.3 : 1 }}>
          <Icon name="moveUp" size={18} color={t.c.ink2} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`下移「${m.label}」`} disabled={i === cats.length - 1} onPress={() => set({ categories: moveCategory(cats, c.id, 1) })} hitSlop={6} testID={`cat-down-${c.id}`}
          style={{ padding: t.space[2], borderRadius: t.radius.pill, opacity: i === cats.length - 1 ? 0.3 : 1 }}>
          <Icon name="moveDown" size={18} color={t.c.ink2} />
        </Pressable>
        <Switch value={c.on} disabled={c.locked} onValueChange={(v) => set({ categories: toggleCategory(cats, c.id, v) })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel={`開啟「${m.label}」`} testID={`cat-on-${c.id}`} />
      </View>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="自訂生活資訊" testID="cards-sheet"
      footer={<Button label="恢復預設" variant="outline" block onPress={() => set({ cards: undefined, hiddenTips: undefined, categories: undefined, yiJi: undefined })} testID="cards-reset" />}>
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>分類</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>關掉的分類不顯示、也不會去抓資料。停班停課屬安全資訊，一律保留。</Text>
      {cats.map(catRow)}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }} testID="yiji-row">
        <View style={{ flex: 1 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>顯示宜忌</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>農民曆的宜與忌，僅供參考</Text>
        </View>
        <Switch value={settings.yiJi !== false} onValueChange={(v) => set({ yiJi: v })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="顯示宜忌" testID="yiji-on" />
      </View>
      <View style={{ height: 1, backgroundColor: t.c.divider }} />
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>今天頁卡片</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>只影響畫面；推播提醒照常（到「資料來源」調整）。</Text>
      {main.map((id, i) => (
        <Fragment key={id}>
          {row(id, i)}
          {LIFE_CARDS.filter((c) => c.partOf === id).map((c) => row(c.id, null))}
          {id === 'tips' && lifeCardOn(cards, 'tips') ? (
            <View style={{ paddingLeft: t.space[5], gap: t.space[2], paddingBottom: t.space[2] }}>
              <Text style={[t.type.caption, { color: t.c.muted }]}>要看的提醒</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {LIFE_TIP_GROUPS.map((g) => {
                  const shown = !hidden.has(g.id);
                  return <Chip key={g.id} label={g.label} selected={shown} testID={`tip-group-${g.id}`}
                    onPress={() => { const next = new Set(hidden); if (shown) next.add(g.id); else next.delete(g.id); set({ hiddenTips: [...next] }); }} />;
                })}
              </View>
            </View>
          ) : null}
          {META.get(id) ? <View style={{ height: 1, backgroundColor: t.c.divider }} /> : null}
        </Fragment>
      ))}
    </BottomSheet>
  );
}
