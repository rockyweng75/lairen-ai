import { LIFE_CHECKED_AT } from '@home/shared';
import { View } from 'react-native';
import { Badge, SettingsGroup, SettingsRow } from '../../components';
import { Icon, type IconName } from '../../components/Icon';
import type { SourceRow } from '../../data/lifeSources';
import { useTheme } from '../../theme';

const SOURCE_ICON: Record<string, IconName> = { openMeteo: 'weather', cwaAlert: 'alert', tdx: 'train', oil: 'fuel', invoice: 'receipt', calendar: 'calendar', suspension: 'dayOff', recall: 'warning' };

/** 資料來源清單：每個開放資料來源一列（狀態＋今天用量），點一下看授權與設定金鑰 */
export function SourcesSection({ rows, onOpen }: { rows: SourceRow[]; onOpen: (r: SourceRow) => void }) {
  const t = useTheme();
  return (
    <SettingsGroup title="資料來源" testID="life-sources"
      footer={`資料直接從手機向各來源取得，不經過我們的伺服器。用到每日上限的 80% 就停止自動更新、只能手動更新；桌面小工具與通知只讀手機上的結果。查詢日期 ${LIFE_CHECKED_AT}。`}>
      {rows.map((r) => (
        <SettingsRow key={r.id} icon={SOURCE_ICON[r.id] ?? 'cloud'} label={r.name}
          detail={r.kind === 'unsupported' ? r.provider : `${r.provider}・今天 ${r.used}／${r.budget}`}
          onPress={() => onOpen(r)} testID={`source-${r.id}`}
          right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}><Badge label={r.status.label} tone={r.status.tone} /><Icon name="forward" size={18} color={t.c.muted} /></View>} />
      ))}
    </SettingsGroup>
  );
}
