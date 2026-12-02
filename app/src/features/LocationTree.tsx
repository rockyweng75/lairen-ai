import { checkLocationPlacement, depthOf, descendantIds, locationPath, MAX_LOCATION_DEPTH, moveTargets, SPACE_TEMPLATES } from '@home/shared';
import { type ReactNode, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, ConfirmDialog, EmptyState, FormField, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../components';
import { LocationPicker } from './LocationPicker';
import { LocationRow, locationItemCounts, locationNodes } from '../data/inventory';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { Icon } from '../components/Icon';

type SheetState = { mode: 'add'; parentId: string | null } | { mode: 'edit'; node: LocationRow };

/**
 * 位置樹（#63：原「位置」分頁移到物品頁「依位置」檢視）：最多 4 層；搬移排除自己與子孫；有子位置不能刪；有物品需選搬移目標；可復原。
 * renderItems：每個位置底下列出的物品（null＝未指定位置）。
 */
export function LocationTree({ renderItems }: { renderItems?: (locationId: string | null) => ReactNode }) {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const nodes = useMemo(() => locationNodes(sync), [sync]);
  const counts = useMemo(() => locationItemCounts(sync), [sync]);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [blocked, setBlocked] = useState<LocationRow | null>(null);
  const [moving, setMoving] = useState<{ node: LocationRow; target: string | null } | null>(null);

  // 依樹狀順序展開
  const ordered: Array<LocationRow & { depth: number }> = [];
  const walk = (pid: string | null, depth: number) => {
    for (const n of nodes.filter((x) => (x.parentId ?? null) === pid)) {
      ordered.push({ ...n, depth });
      walk(n.id, depth + 1);
    }
  };
  walk(null, 1);

  const openAdd = (pid: string | null) => {
    setSheet({ mode: 'add', parentId: pid });
    setName('');
    setParentId(pid);
    setError(undefined);
  };
  const openEdit = (n: LocationRow) => {
    setSheet({ mode: 'edit', node: n });
    setName(n.name);
    setParentId(n.parentId);
    setError(undefined);
  };

  const save = () => {
    if (!sheet) return;
    const id = sheet.mode === 'edit' ? sheet.node.id : undefined;
    const err = checkLocationPlacement(nodes, { id, name, parentId });
    if (err) return setError(err);
    if (sheet.mode === 'add') {
      mutate(mutations.createLocation({ name: name.trim(), parentId }, nodes.filter((n) => (n.parentId ?? null) === parentId).length));
      toast.show({ aboveNav: true, message: `已新增「${locationPath(nodes, parentId) ? `${locationPath(nodes, parentId)} › ` : ''}${name.trim()}」` });
    } else {
      mutate(mutations.updateLocation(sheet.node.id, { name: name.trim(), parentId }));
      toast.show({ aboveNav: true, message: parentId !== sheet.node.parentId ? `已搬到「${locationPath(nodes, parentId) || '最上層'}」` : `已改名為「${name.trim()}」` });
    }
    setSheet(null);
  };

  const remove = (n: LocationRow) => {
    if (nodes.some((x) => x.parentId === n.id)) return setBlocked(n);
    if ((counts.get(n.id) ?? 0) > 0) return setMoving({ node: n, target: n.parentId });
    doDelete(n);
  };
  const doDelete = (n: LocationRow, moveTo?: string) => {
    mutate(mutations.deleteLocation(sync, n.id, moveTo));
    toast.show({
      aboveNav: true,
      message: moveTo ? `已刪除「${n.name}」，物品搬到「${locationPath(nodes, moveTo)}」` : `已刪除「${n.name}」`,
      onUndo: async () => mutate(mutations.restoreLocation(n.id)),
    });
  };

  const editingId = sheet?.mode === 'edit' ? sheet.node.id : null;
  const parentChoices = editingId ? moveTargets(nodes, editingId) : nodes.filter((n) => depthOf(nodes, n.id) < MAX_LOCATION_DEPTH);
  const unusedTemplates = SPACE_TEMPLATES.filter((s) => !nodes.some((n) => !n.parentId && n.name === s));

  return (
    <View style={{ gap: t.space[3] }} testID="loc-tree">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <Text style={[t.type.caption, { color: t.c.muted, flex: 1 }]}>例：客廳 › 電視櫃 › 左抽屜，最多 {MAX_LOCATION_DEPTH} 層</Text>
          <Button label="新增位置" icon="add" size="sm" variant="outline" onPress={() => openAdd(null)} testID="loc-add" />
        </View>
        {ordered.length ? <SwipeHint text="向左滑可編輯或刪除位置" /> : <EmptyState icon="locations" text="還沒有位置。先建立家裡的空間，物品就知道放在哪。" actionLabel="新增空間（例：主臥室）" onAction={() => openAdd(null)} />}
        <SwipeGroup>
          {ordered.map((n) => (
            <View key={n.id} style={{ marginLeft: (n.depth - 1) * 16, gap: t.space[2] }}>
              <SwipeRow id={n.id} testID={`loc-${n.name}`} onPress={() => openEdit(n)} actions={[{ label: '編輯', icon: 'edit', onPress: () => openEdit(n) }, { label: '刪除', icon: 'delete', onPress: () => remove(n) }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                  <Icon name="locations" size={18} color={t.c.ink2} />
                  <View style={{ flex: 1 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{n.name}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]}>{counts.get(n.id) ? `${counts.get(n.id)} 項物品` : '沒有物品'}</Text>
                  </View>
                  {n.depth < MAX_LOCATION_DEPTH ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={`在「${n.name}」底下新增`} hitSlop={8} onPress={() => openAdd(n.id)} testID={`loc-add-child-${n.name}`}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="add" size={16} color={t.accent} /><Text style={[t.type.control, { color: t.accent }]}>子位置</Text></View>
                    </Pressable>
                  ) : null}
                </View>
              </SwipeRow>
              {renderItems ? renderItems(n.id) : null}
            </View>
          ))}
        </SwipeGroup>
        {renderItems ? renderItems(null) : null}
        {ordered.length && unusedTemplates.length ? (
          <View style={{ gap: t.space[2] }}>
            <Text style={[t.type.label, { color: t.c.muted }]}>快速加入空間</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {unusedTemplates.map((s) => (
                <Chip key={s} icon="add" label={s} onPress={() => { mutate(mutations.createLocation({ name: s, parentId: null }, ordered.filter((o) => o.depth === 1).length)); toast.show({ aboveNav: true, message: `已新增「${s}」` }); }} />
              ))}
            </View>
          </View>
        ) : null}

      <BottomSheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet?.mode === 'edit' ? `編輯「${sheet.node.name}」` : '新增位置'} footer={<Button label={sheet?.mode === 'edit' ? '儲存' : '新增位置'} block onPress={save} testID="loc-save" />} testID="loc-sheet">
        <FormField label="名稱" value={name} onChangeText={(v) => { setName(v); setError(undefined); }} maxLength={20} placeholder="例：電視櫃" error={error} testID="loc-name" />
        <View style={{ gap: t.space[1] }}>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>放在</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            <Chip role="radio" label="最上層" selected={parentId === null} onPress={() => { setParentId(null); setError(undefined); }} />
            {parentChoices.map((n) => <Chip key={n.id} role="radio" label={locationPath(nodes, n.id)} selected={parentId === n.id} onPress={() => { setParentId(n.id); setError(undefined); }} testID={`loc-parent-${n.name}`} />)}
          </View>
          {editingId ? <Text style={[t.type.caption, { color: t.c.muted }]}>不能搬到自己或底下的位置，也不能超過 {MAX_LOCATION_DEPTH} 層</Text> : null}
        </View>
      </BottomSheet>

      <BottomSheet visible={!!moving} onClose={() => setMoving(null)} title={`刪除「${moving?.node.name ?? ''}」`} footer={<Button label="搬移物品並刪除" variant="danger" block disabled={!moving?.target} onPress={() => { if (moving?.target) { doDelete(moving.node, moving.target); setMoving(null); } }} testID="loc-move-delete" />}>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>這裡還有 {moving ? counts.get(moving.node.id) : 0} 項物品，要搬到哪裡？</Text>
        {moving ? <LocationPicker label="搬到" value={moving.target} onChange={(v) => setMoving((m) => (m ? { ...m, target: v } : m))} allowNone={false} exclude={new Set([moving.node.id, ...descendantIds(nodes, moving.node.id)])} testID="loc-move-target" /> : null}
      </BottomSheet>

      <ConfirmDialog visible={!!blocked} blocked title={`不能刪除「${blocked?.name ?? ''}」`} message="這個位置底下還有其他位置，請先把它們搬走或刪除。" confirmLabel="" onConfirm={() => {}} onCancel={() => setBlocked(null)} />
    </View>
  );
}
