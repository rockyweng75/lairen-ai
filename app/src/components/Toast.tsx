import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';

export interface ToastOptions {
  /** 完成式、帶結果：「已移除 媽媽」 */
  message: string;
  /** 可撤銷的操作附「復原」；復原成功後自動顯示「已復原」 */
  onUndo?: () => void | Promise<void>;
  /** 有底部選單時設 true，提示列位於選單上方 16px */
  aboveNav?: boolean;
  /** 另一個動作（例：用到 0 時「加進採購清單」）；點了執行並收起提示列 */
  action?: { label: string; onPress: () => void; testID?: string };
}

interface ToastApi {
  show: (opts: ToastOptions) => void;
  hide: () => void;
}

export const TOAST_DURATION_MS = 4500;
const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<(ToastOptions & { key: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setCurrent(null);
  }, []);

  // 新的提示取代舊的，不堆疊
  const show = useCallback((opts: ToastOptions) => {
    if (timer.current) clearTimeout(timer.current);
    seq.current += 1;
    setCurrent({ ...opts, key: seq.current });
    timer.current = setTimeout(() => setCurrent(null), TOAST_DURATION_MS);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const api = useMemo(() => ({ show, hide }), [show, hide]);
  return (
    <ToastContext.Provider value={api}>
      <View style={styles.fill}>
        {children}
        {current && (
          <ToastView key={current.key} message={current.message} onUndo={current.onUndo} action={current.action} aboveNav={current.aboveNav} onDone={hide} onRestored={() => show({ message: '已復原', aboveNav: current.aboveNav })} />
        )}
      </View>
    </ToastContext.Provider>
  );
}

export function ToastView({ message, onUndo, action, aboveNav, onDone, onRestored }: ToastOptions & { onDone: () => void; onRestored: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="toast"
      style={[
        styles.toast,
        {
          left: t.space[4], right: t.space[4],
          bottom: aboveNav ? t.size.nav - 8 + Math.max(8, insets.bottom) + t.space[4] : insets.bottom + t.space[6],
          backgroundColor: t.c.toastBg, borderRadius: t.radius.md, paddingHorizontal: t.space[4],
        },
      ]}
    >
      <Text style={[t.type.control, { color: t.c.toastFg, flex: 1 }]}>{message}</Text>
      {action && (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          testID={action.testID ?? 'toast-action'}
          onPress={() => {
            onDone();
            action.onPress();
          }}
          style={{ minHeight: t.size.touch, justifyContent: 'center', paddingLeft: t.space[3] }}
        >
          <Text style={[t.type.control, { color: t.c.toastAction, fontWeight: '700' }]}>{action.label}</Text>
        </Pressable>
      )}
      {onUndo && (
        <Pressable
          accessibilityRole="button"
          testID="toast-undo"
          disabled={busy}
          hitSlop={8}
          onPress={async () => {
            setBusy(true);
            try {
              await onUndo();
              onRestored();
            } catch {
              onDone();
            }
          }}
          style={{ minHeight: t.size.touch, justifyContent: 'center', paddingLeft: t.space[3] }}
        >
          <Text style={[t.type.control, { color: t.c.toastAction, fontWeight: '700' }]}>復原</Text>
        </Pressable>
      )}
    </View>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast 需要在 ToastProvider 內使用');
  return ctx;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  toast: { position: 'absolute', minHeight: 52, flexDirection: 'row', alignItems: 'center' },
});
