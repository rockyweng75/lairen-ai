import { View } from 'react-native';
import { colors } from '../theme/tokens';

/** Code 39 條碼（手機條碼載具）。條碼必須固定黑白高對比，不隨主題變化 */
const T: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '+': 'nwnnnwnwn', '/': 'nwnwnnnwn', '*': 'nwnnwnwnn',
};
const DARK = colors.light.ink;
const LIGHT = colors.light.surface;

export function Barcode39({ value, height = 72, unit = 2, testID }: { value: string; height?: number; unit?: number; testID?: string }) {
  const s = `*${value}*`;
  const bars: Array<{ w: number; dark: boolean }> = [];
  for (let i = 0; i < s.length; i++) {
    const p = T[s[i]];
    if (!p) continue;
    for (let k = 0; k < 9; k++) bars.push({ w: (p[k] === 'w' ? 3 : 1) * unit, dark: k % 2 === 0 });
    if (i < s.length - 1) bars.push({ w: unit, dark: false });
  }
  return (
    <View testID={testID} accessibilityLabel={`條碼 ${value}`} style={{ flexDirection: 'row', backgroundColor: LIGHT, paddingHorizontal: unit * 10, paddingVertical: unit * 4, alignSelf: 'center' }}>
      {bars.map((b, i) => <View key={i} style={{ width: b.w, height, backgroundColor: b.dark ? DARK : LIGHT }} />)}
    </View>
  );
}
