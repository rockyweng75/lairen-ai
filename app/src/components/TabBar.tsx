import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';

/** 頁內分頁（底線式）：放在模組頁首的分段切換下面時用這個，避免兩條分段切換疊在一起 */
export function TabBar<T extends string>({ value, options, onChange, testID }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; testID?: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" testID={testID} style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: t.c.border }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(o.value)} testID={testID ? `${testID}-${o.value}` : undefined}
            style={{ flex: 1, minHeight: t.size.touch, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderColor: on ? t.accent : 'transparent', marginBottom: -1 }}>
            <Text style={[t.type.control, { color: on ? t.c.ink : t.c.muted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
