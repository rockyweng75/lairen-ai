import { ReactNode, useState } from 'react';
import { Pressable, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 區塊卡片：標題＋內容；hint 是固定說明，收在標題旁的圖示裡，點了才展開 */
export function Section({ title, icon, right, hint, children, style, testID }: { title?: string; icon?: IconName; right?: ReactNode; hint?: ReactNode; children: ReactNode; style?: ViewStyle; testID?: string }) {
  const t = useTheme();
  const [showHint, setShowHint] = useState(false);
  return (
    <View testID={testID} style={[{ gap: t.space[2] }, style]}>
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 24, gap: t.space[2] }}>
          {icon ? <Icon name={icon} size={18} color={t.c.ink2} /> : null}
          <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: hint ? undefined : 1 }]}>{title}</Text>
          {hint ? (
            <View style={{ flex: 1, alignItems: 'flex-start' }}>
              <Pressable accessibilityRole="button" accessibilityLabel={showHint ? `收起「${title}」說明` : `「${title}」說明`} accessibilityState={{ expanded: showHint }} hitSlop={10} onPress={() => setShowHint((v) => !v)} testID={testID ? `${testID}-hint` : undefined}>
                <Icon name="info" size={16} color={showHint ? t.accent : t.c.muted} />
              </Pressable>
            </View>
          ) : null}
          {right}
        </View>
      ) : null}
      {hint && showHint ? <Text style={[t.type.caption, { color: t.c.muted }]}>{hint}</Text> : null}
      {children}
    </View>
  );
}

export function Card({ children, style, testID }: { children: ReactNode; style?: ViewStyle; testID?: string }) {
  const t = useTheme();
  return <View testID={testID} style={[{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.xl, padding: t.space[4], gap: t.space[2] }, style]}>{children}</View>;
}
