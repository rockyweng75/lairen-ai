import { sourceAttributions, sourceCredit, type LifeSourceId } from '@home/shared';
import { Linking, Text, View } from 'react-native';
import { useTheme } from '../theme';

/**
 * issue 100 生活資訊卡片底部的來源列：「資料來源：○○・HH:mm 更新」；Open-Meteo（CC BY）與空品（Copernicus CAMS）另列授權標示並可點開。
 * 文字一律從 @home/shared LIFE_SOURCES 讀。
 */
export function SourceCredit({ ids, at, note, color, testID }: { ids: readonly LifeSourceId[]; at?: number | null; note?: string; color?: string; testID?: string }) {
  const t = useTheme();
  const attrs = sourceAttributions(ids, at);
  const c = color ?? t.c.muted;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space[2] }} testID={testID}>
      <Text style={[t.type.micro, { color: c }]}>{sourceCredit(ids, at, note)}</Text>
      {attrs.map((a, i) => (
        <Text key={a.text} accessibilityRole="link" onPress={() => void Linking.openURL(a.url).catch(() => 0)} style={[t.type.micro, { color: c, textDecorationLine: 'underline' }]} testID={testID ? `${testID}-link${i ? `-${i}` : ''}` : undefined}>
          {a.text}
        </Text>
      ))}
    </View>
  );
}
