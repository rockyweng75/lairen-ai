import { LIFE_SOURCES, type LifeSettings } from '@home/shared';
import { Linking, Pressable, Text, View } from 'react-native';
import { Badge, BottomSheet } from '../../../../components';
import { Icon } from '../../../../components/Icon';
import type { SourceRow } from '../../sources';
import { useTheme } from '../../../../theme';
import { PlatformPlanForm } from './PlatformPlanForm';
import { MeteoKeyForm } from './MeteoKeyForm';
import { TdxKeyForm } from './TdxKeyForm';
import type { LifeData } from '../useLife';
import { CwaKeyForm } from './CwaKeyForm';
import { SharedKeyNotice } from '../../../../features/keyShare/SharedKeyNotice';

/** 資料來源明細：狀態、今天用量、授權、限制、官方說明；需要金鑰的來源在這裡設定 */
export function SourceSheet({ row, life, settings, onClose, onSaveSettings }: {
  row: SourceRow | null; life: LifeData; settings: LifeSettings; onClose: () => void; onSaveSettings: (s: LifeSettings) => Promise<void>;
}) {
  const t = useTheme();
  if (!row) return null;
  return (
    <BottomSheet visible onClose={onClose} title={row.name} testID="source-sheet">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Badge label={row.status.label} tone={row.status.tone} />
        {row.kind !== 'unsupported' ? <Text style={[t.type.caption, { color: t.c.muted }]}>今天已用 {row.used} 次／上限 {row.budget}</Text> : null}
      </View>
      {row.note ? <Text style={[t.type.body, { color: t.c.ink2 }]}>{row.note}</Text> : null}

      {row.kind === 'cwa' ? <><SharedKeyNotice service="cwa" usedBy={life.sharedBy.cwa} /><CwaKeyForm keys={life.ownKeys} /></> : null}
      {row.kind === 'paid' && row.platform ? (
        <PlatformPlanForm platform={row.platform} life={life} settings={settings} onSaveSettings={onSaveSettings}>
          {row.platform === 'tdx'
            ? <><SharedKeyNotice service="tdx" usedBy={life.sharedBy.tdx} /><TdxKeyForm keys={life.ownKeys} /></>
            : <><SharedKeyNotice service="openMeteo" usedBy={life.sharedBy.openMeteo} /><MeteoKeyForm keys={life.ownKeys} /></>}
        </PlatformPlanForm>
      ) : null}

      {row.sources.map((id) => {
        const src = LIFE_SOURCES[id];
        return (
          <View key={id} style={{ gap: 2, paddingTop: t.space[2], borderTopWidth: 1, borderTopColor: t.c.border }} testID={`source-detail-${id}`}>
            <Text style={[t.type.label, { color: t.c.ink }]}>{src.name}・{src.provider}</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>授權：{src.license}</Text>
            {src.attributionText ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>標示：{src.attributionText.replace('{year}', String(new Date().getFullYear()))}</Text> : null}
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>App 的處理：{src.processing}</Text>
            <Text style={[t.type.caption, { color: t.c.ink2 }]}>限制：{src.limits}</Text>
            {[...(src.licenseUrl ? [src.licenseUrl] : []), ...src.docs.slice(0, 2)].map((url) => (
              <Pressable key={url} accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 }}>
                <Icon name="open" size={14} color={t.accent} />
                <Text style={[t.type.caption, { color: t.accent }]} numberOfLines={1}>{url.replace(/^https?:\/\//, '')}</Text>
              </Pressable>
            ))}
          </View>
        );
      })}
    </BottomSheet>
  );
}
