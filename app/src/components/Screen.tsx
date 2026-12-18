import { ReactNode, type RefObject } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../theme';

/** scrollRef：需要程式捲動時（例：法律文件目錄跳到章節） */
export function Screen({ title, subtitle, children, footer, headerRight, scrollRef }: { title?: string; subtitle?: string; children: ReactNode; footer?: ReactNode; headerRight?: ReactNode; scrollRef?: RefObject<ScrollViewInstance | null> }) {
  const t = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[4], flexGrow: 1 }}>
          {title ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space[3] }}>
              <View style={{ flex: 1, gap: t.space[1] }}>
                <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink }]}>{title}</Text>
                {subtitle ? <Text style={[t.type.body, { color: t.c.ink2 }]}>{subtitle}</Text> : null}
              </View>
              {headerRight}
            </View>
          ) : null}
          {children}
        </ScrollView>
        {footer ? <View style={{ padding: t.space[4], gap: t.space[2] }}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
