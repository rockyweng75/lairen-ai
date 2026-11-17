import { code39Bars, isCode39Encodable } from '@home/shared';
import { View } from 'react-native';
import { colors } from '../theme/tokens';

/** Code 39 條碼（手機條碼載具）。條碼必須固定黑白高對比，不隨主題變化；編碼在 @home/shared code39 */
const DARK = colors.light.ink;
const LIGHT = colors.light.surface;

export function Barcode39({ value, height = 72, unit = 2, testID }: { value: string; height?: number; unit?: number; testID?: string }) {
  const bars = isCode39Encodable(value) ? code39Bars(value) : [];
  return (
    <View testID={testID} accessibilityLabel={`條碼 ${value}`} style={{ flexDirection: 'row', backgroundColor: LIGHT, paddingHorizontal: unit * 10, paddingVertical: unit * 4, alignSelf: 'center' }}>
      {bars.map((b, i) => <View key={i} style={{ width: b.width * unit, height, backgroundColor: b.dark ? DARK : LIGHT }} />)}
    </View>
  );
}
