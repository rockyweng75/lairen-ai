import { Text, View } from 'react-native';
import { useTheme } from '../theme';

export function Notice({ text, tone = 'danger', testID }: { text: string; tone?: 'danger' | 'info'; testID?: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="alert" testID={testID} style={{ backgroundColor: tone === 'danger' ? t.c.dangerTint : t.c.infoTint, borderRadius: t.radius.md, padding: t.space[3] }}>
      <Text style={[t.type.control, { color: tone === 'danger' ? t.c.danger : t.c.info }]}>{text}</Text>
    </View>
  );
}
