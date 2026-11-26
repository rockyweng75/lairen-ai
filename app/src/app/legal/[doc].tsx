import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';
import { BackHeader, EmptyState, Screen, Section } from '../../components';
import { isLegalDocId, legalDoc } from '../../data/legal';
import { LegalMarkdown } from '../../features/LegalMarkdown';
import { useTheme } from '../../theme';

/**
 * 法律文件全文（#90）：服務條款、隱私權政策、程式授權（中文說明＋英文全文，以英文版為準）。
 * 首次開啟的使用聲明也連到這裡（還沒同意時允許停留）。
 */
export default function LegalDocScreen() {
  const t = useTheme();
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  if (!isLegalDocId(doc)) {
    return (
      <Screen>
        <BackHeader title="文件" />
        <EmptyState text="找不到這份文件" />
      </Screen>
    );
  }
  const d = legalDoc(doc);
  return (
    <Screen>
      <BackHeader title={d.title} />
      <View testID={`legal-doc-${doc}`} style={{ gap: t.space[3] }}>
        {'original' in d ? (
          <>
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="legal-license-name">PolyForm Noncommercial License 1.0.0</Text>
            <LegalMarkdown source={d.body} testID="legal-doc-body" />
            <Section title="Required Notice">
              <Text selectable style={[t.type.caption, { color: t.c.ink2 }]} testID="legal-notice">{d.notice}</Text>
            </Section>
            <Section title="授權全文（英文，以此為準）">
              <LegalMarkdown source={d.original} testID="legal-license-original" />
            </Section>
          </>
        ) : (
          <>
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="legal-doc-version">{`版本 ${d.version}・${d.effective} 生效`}</Text>
            <LegalMarkdown source={d.body} testID="legal-doc-body" />
          </>
        )}
      </View>
    </Screen>
  );
}
