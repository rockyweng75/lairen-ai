import { sourceAttribution, sourceCredit, type LifeSourceId } from '@home/shared';
import { Linking, Text, View } from 'react-native';
import { useTheme } from '../theme';

/**
 * issue 100 生活資訊卡片底部的來源列：「資料來源：○○・HH:mm 更新」；Open-Meteo 另列 CC BY 標示並可點開。
 * 文字一律從 @home/shared LIFE_SOURCES 讀。
 */
export function SourceCredit({ ids, at, note, color, testID }: { ids: readonly LifeSourceId[]; at?: number | null; note?: string; color?: string; testID?: string }) {
  const t = useTheme();
  const attr = sourceAttribution(ids);
  const c = color ?? t.c.muted;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space[2] }} testID={testID}>
      <Text style={[t.type.micro, { color: c }]}>{sourceCredit(ids, at, note)}</Text>
      {attr ? (
        <Text accessibilityRole="link" onPress={() => void Linking.openURL(attr.url).catch(() => 0)} style={[t.type.micro, { color: c, textDecorationLine: 'underline' }]} testID={testID ? `${testID}-link` : undefined}>
          {attr.text}
        </Text>
      ) : null}
    </View>
  );
}
