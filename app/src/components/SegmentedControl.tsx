import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';

/** 分段切換（2–4 項）：選取項白底浮起，不用模組主色 */
export function SegmentedControl<T extends string>({ value, options, onChange, testID }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; testID?: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" testID={testID} style={{ flexDirection: 'row', backgroundColor: t.c.segment, borderRadius: t.radius.md, padding: 4 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            testID={testID ? `${testID}-${o.value}` : undefined}
            style={{ flex: 1, height: 38, borderRadius: t.radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.c.surface : 'transparent' }}
          >
            <Text style={[t.type.control, { color: on ? t.c.ink : t.c.muted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
