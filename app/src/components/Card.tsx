import { ReactNode } from 'react';
import { Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** 區塊卡片：標題＋內容 */
export function Section({ title, icon, right, children, style, testID }: { title?: string; icon?: IconName; right?: ReactNode; children: ReactNode; style?: ViewStyle; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={[{ gap: t.space[2] }, style]}>
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 24, gap: t.space[2] }}>
          {icon ? <Icon name={icon} size={18} color={t.c.ink2} /> : null}
          <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Card({ children, style, testID }: { children: ReactNode; style?: ViewStyle; testID?: string }) {
  const t = useTheme();
  return <View testID={testID} style={[{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.xl, padding: t.space[4], gap: t.space[2] }, style]}>{children}</View>;
}
