import { PET_COLLECTION_TABS, type PetCollectionItem, type PetCollectionTab } from '@home/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Icon, SegmentedControl } from '../../../components';
import { useTheme } from '../../../theme';

/** 收集冊（issue 209）：拿到的打勾，沒拿到的顯示鎖頭與取得方式 */
export function PetCollectionSheet({ visible, onClose, data }: { visible: boolean; onClose: () => void; data: Record<PetCollectionTab, PetCollectionItem[]> }) {
  const t = useTheme();
  const [tab, setTab] = useState<PetCollectionTab>('unlock');
  const list = data[tab];
  const got = list.filter((i) => i.got).length;
  return (
    <BottomSheet visible={visible} onClose={onClose} title="收集冊" testID="pet-collection-sheet"
      header={<SegmentedControl value={tab} options={PET_COLLECTION_TABS.map(([value, label]) => ({ value, label }))} onChange={setTab} testID="pet-collection-tab" />}>
      <Text style={[t.type.caption, { color: t.c.muted }]}>已收集 {got}／{list.length}</Text>
      {list.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {list.map((i) => (
            <View key={i.key} accessibilityLabel={`${i.label}，${i.got ? '已收集' : `還沒收集，${i.how}`}`} testID={`pet-col-${i.key}`}
              style={{ width: '47%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[2], borderRadius: t.radius.lg, borderWidth: 1, borderColor: i.got ? t.accent : t.c.border, backgroundColor: i.got ? t.accentTint : t.c.surface }}>
              <Icon name={i.got ? 'check' : 'lock'} size={16} color={i.got ? t.accent : t.c.muted} />
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: i.got ? t.c.ink : t.c.muted }]} numberOfLines={1}>{i.label}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={2}>{i.how}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : <Text style={[t.type.body, { color: t.c.ink2 }]}>還沒有</Text>}
    </BottomSheet>
  );
}
