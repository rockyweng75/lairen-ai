import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  Animated, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 標題可帶數量：「完成採購・2 項」 */
  title: string;
  children: ReactNode;
  /** 底部主按鈕（Button lg primary），鍵盤彈出時保持可見 */
  footer?: ReactNode;
  /** 固定在標題下方、不隨內容捲動的區塊（例：即時預覽） */
  header?: ReactNode;
  testID?: string;
}

const CLOSE_DRAG = 80;

/** 從底部滑出的面板：點遮罩或下滑關閉；最高到畫面頂端留 30px，超過時面板內捲動；底部保留系統導覽列（Android 虛擬按鍵）的空間 */
export function BottomSheet({ visible, onClose, title, children, footer, header, testID }: BottomSheetProps) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const drag = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      drag.setValue(height);
      Animated.timing(drag, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start();
    } else if (mounted) {
      Animated.timing(drag, { toValue: height, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > CLOSE_DRAG || g.vy > 1.2) onClose();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: Platform.OS !== 'web' }).start();
      },
    }),
  ).current;

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable testID={testID ? `${testID}-scrim` : 'sheet-scrim'} accessibilityLabel="關閉" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.scrim }]} onPress={onClose} />
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: height - 30 - insets.top,
              backgroundColor: t.c.surface,
              borderTopLeftRadius: t.radius['2xl'],
              borderTopRightRadius: t.radius['2xl'],
              paddingHorizontal: t.space[5],
              paddingBottom: t.space[6] + insets.bottom,
              transform: [{ translateY: drag }],
            },
          ]}
        >
          <View {...pan.panHandlers} style={{ paddingTop: t.space[2], paddingBottom: t.space[3] }}>
            <View style={[styles.handle, { backgroundColor: t.c.fieldBorder }]} />
            <Text accessibilityRole="header" style={[t.type.sheetTitle, { color: t.c.ink, marginTop: t.space[3] }]}>
              {title}
            </Text>
          </View>
          {header ? <View style={{ gap: t.space[2], paddingBottom: t.space[3] }}>{header}</View> : null}
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.body} contentContainerStyle={{ gap: t.space[3], paddingBottom: t.space[4] }}>
            {children}
          </ScrollView>
          {footer}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%' },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center' },
  body: { flexGrow: 0 },
});
