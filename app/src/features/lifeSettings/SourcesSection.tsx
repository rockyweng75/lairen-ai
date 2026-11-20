import { LIFE_CHECKED_AT } from '@home/shared';
import { Pressable, Text, View } from 'react-native';
import { Badge, Section } from '../../components';
import { Icon } from '../../components/Icon';
import type { SourceRow } from '../../data/lifeSources';
import { useTheme } from '../../theme';

/** 資料來源清單：每個開放資料來源一列（狀態＋今天用量），點一下看授權與設定金鑰 */
export function SourcesSection({ rows, onOpen }: { rows: SourceRow[]; onOpen: (r: SourceRow) => void }) {
  const t = useTheme();
  return (
    <Section title="資料來源" icon="cloud" testID="life-sources">
      {rows.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={`${r.name}，${r.status.label}`} onPress={() => onOpen(r)} testID={`source-${r.id}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: t.space[2] }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[t.type.body, { color: r.kind === 'unsupported' ? t.c.muted : t.c.ink }]}>{r.name}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>
              {r.kind === 'unsupported' ? r.provider : `${r.provider}・今天 ${r.used}／${r.budget}`}
            </Text>
          </View>
          <Badge label={r.status.label} tone={r.status.tone} />
          <Icon name="forward" size={16} color={t.c.muted} />
        </Pressable>
      ))}
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        資料直接從手機向各來源取得，不經過我們的伺服器。用到每日上限的 80% 就停止自動更新、只能手動更新；桌面小工具與通知只讀手機上的結果。查詢日期 {LIFE_CHECKED_AT}。
      </Text>
    </Section>
  );
}
