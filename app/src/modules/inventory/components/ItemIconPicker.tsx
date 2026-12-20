import { DEFAULT_ITEM_ICON, ITEM_ICON_GROUPS, matchItemIcon } from '@home/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ItemIcon, ItemIconGlyph } from '../../../components/ItemIcon';
import { useTheme } from '../../../theme';

/**
 * 品項圖示：預設依名稱與標籤自動配對；展開可自己挑，挑過就不再自動換，也可改回自動。
 * value 為 null 表示自動。
 */
export function ItemIconPicker({ name, tags, kind, value, onChange }: { name: string; tags: string[]; kind: 'Consumable' | 'Asset'; value: string | null; onChange: (v: string | null) => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const auto = matchItemIcon(name, tags, kind);
  const asset = kind === 'Asset';
  const fg = asset ? t.c.info : t.c.inventory;
  const tint = asset ? t.c.infoTint : t.c.inventoryTint;
  const groups = asset
    ? [...ITEM_ICON_GROUPS.filter((g) => g.key === 'appliance'), ...ITEM_ICON_GROUPS.filter((g) => g.key !== 'appliance')]
    : ITEM_ICON_GROUPS;
  const cell = (icon: string, label: string, selected: boolean, onPress: () => void) => (
    <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label} onPress={onPress} testID={`item-icon-${icon}`}
      style={{ width: 44, height: 44, borderRadius: t.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? tint : t.c.surface, borderWidth: selected ? 2 : 1, borderColor: selected ? fg : t.c.border }}>
      <ItemIconGlyph icon={icon} size={22} color={selected ? fg : t.c.ink2} />
    </Pressable>
  );
  return (
    <View style={{ gap: t.space[2] }}>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>圖示</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <ItemIcon item={{ name, tags, trackingType: kind, icon: value }} size={44} />
        <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]} testID="item-icon-hint">
          {value ? '自己挑的圖示' : auto.by ? `依「${auto.by}」自動配對` : name.trim() ? '找不到對應的圖示，使用預設' : '輸入名稱後自動配對'}
        </Text>
        <Pressable accessibilityRole="button" onPress={() => setOpen((x) => !x)} hitSlop={8} testID="item-icon-toggle">
          <Text style={[t.type.control, { color: t.accent }]}>{open ? '收起' : '更換'}</Text>
        </Pressable>
      </View>
      {open ? (
        <View style={{ gap: t.space[3], paddingTop: t.space[1] }} testID="item-icon-grid">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: value == null }} onPress={() => onChange(null)} testID="item-icon-auto"
              style={{ paddingHorizontal: 14, height: 36, borderRadius: t.radius.pill, justifyContent: 'center', borderWidth: 1, borderColor: value == null ? fg : t.c.fieldBorder, backgroundColor: value == null ? tint : t.c.surface }}>
              <Text style={[t.type.control, { color: value == null ? fg : t.c.ink2 }]}>自動配對</Text>
            </Pressable>
            {cell(DEFAULT_ITEM_ICON[kind], asset ? '預設（插頭）' : '預設（箱子）', value === DEFAULT_ITEM_ICON[kind], () => onChange(DEFAULT_ITEM_ICON[kind]))}
          </View>
          {groups.map((g) => (
            <View key={g.key} style={{ gap: t.space[2] }}>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{g.title}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {g.icons.filter(([icon], i, arr) => arr.findIndex(([x]) => x === icon) === i).map(([icon, kws]) => cell(icon, kws[0], value === icon, () => onChange(icon)))}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
