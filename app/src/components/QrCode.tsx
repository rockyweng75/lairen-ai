import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme';
import { colors } from '../theme/tokens';

// QR Code 需要固定的高對比黑白，不隨主題變化（掃描器需要）
const QR_DARK = colors.light.ink;
const QR_LIGHT = colors.light.surface;

/** QR Code（以方塊繪製，不需要 SVG）；固定深色在淺底，任何主題都能掃 */
export function QrCode({ value, size = 240, testID }: { value: string; size?: number; testID?: string }) {
  const t = useTheme();
  const matrix = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(value);
    q.make();
    const n = q.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
  }, [value]);
  const n = matrix.length;
  const quiet = 4;
  const cell = Math.floor(size / (n + quiet * 2));
  return (
    <View testID={testID} accessibilityLabel="邀請 QR Code" style={{ backgroundColor: QR_LIGHT, padding: cell * quiet, alignSelf: 'center', borderRadius: t.radius.md }}>
      {matrix.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {row.map((dark, c) => <View key={c} style={{ width: cell, height: cell, backgroundColor: dark ? QR_DARK : QR_LIGHT }} />)}
        </View>
      ))}
    </View>
  );
}
