import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

export interface SwipeAction {
  label: string;
  /** 圖示名稱或元件（20px） */
  icon?: IconName | ReactNode;
  /** 預設最右一個 danger（刪除），其餘 info；三個動作時第一個通常是 accent（例：加採購） */
  color?: string;
  onPress: () => void;
}

/** 同時只展開一列 */
interface Group {
  openId: string | null;
  setOpenId: (id: string | null) => void;
}
const SwipeGroupContext = createContext<Group | null>(null);

export function SwipeGroup({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const value = useMemo(() => ({ openId, setOpenId }), [openId]);
  return <SwipeGroupContext.Provider value={value}>{children}</SwipeGroupContext.Provider>;
}

export const SWIPE_THRESHOLD = 64;

export interface SwipeRowProps {
  id: string;
  children: ReactNode;
  /** 一到三個動作，各 72px；預設依序為「編輯」「刪除」；三個時例如「加採購」「編輯」「刪除」 */
  actions: [SwipeAction, SwipeAction, SwipeAction] | [SwipeAction, SwipeAction] | [SwipeAction];
  onPress?: () => void;
  testID?: string;
}

/**
 * 可左滑的清單列：拖動超過 64px 放開停在展開（每個動作 72px：一個 72、兩個 144、三個 216px），不足彈回；
 * 垂直位移較大時讓給捲動；展開時點卡片只收合；拖動後放開不觸發 onPress；Tab 到動作按鈕時自動展開。
 */
export function SwipeRow({ id, children, actions, onPress, testID }: SwipeRowProps) {
  const t = useTheme();
  const group = useContext(SwipeGroupContext);
  const [localOpen, setLocalOpen] = useState(false);
  const open = group ? group.openId === id : localOpen;
  const setOpen = useCallback(
    (v: boolean) => (group ? group.setOpenId(v ? id : group.openId === id ? null : group.openId) : setLocalOpen(v)),
    [group, id],
  );
  const width = t.size.swipe * (actions.length / 2);
  const x = useRef(new Animated.Value(0)).current;
  const base = useRef(0);
  const dragged = useRef(false);
  const reduceMotion = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => (reduceMotion.current = v)).catch(() => {});
  }, []);

  const animateTo = useCallback(
    (to: number) => {
      base.current = to;
      if (reduceMotion.current) x.setValue(to);
      else Animated.timing(x, { toValue: to, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start();
    },
    [x],
  );

  useEffect(() => {
    animateTo(open ? -width : 0);
  }, [open, width, animateTo]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: () => {
          dragged.current = true;
          x.stopAnimation();
        },
        onPanResponderMove: (_, g) => x.setValue(Math.min(0, Math.max(-width, base.current + g.dx))),
        onPanResponderRelease: (_, g) => {
          const shouldOpen = open ? g.dx < SWIPE_THRESHOLD : -g.dx > SWIPE_THRESHOLD;
          setOpen(shouldOpen);
          animateTo(shouldOpen ? -width : 0);
          setTimeout(() => (dragged.current = false), 0);
        },
        onPanResponderTerminate: () => {
          animateTo(open ? -width : 0);
          dragged.current = false;
        },
      }),
    [open, width, setOpen, animateTo, x],
  );

  const handlePress = () => {
    if (dragged.current) return;
    if (open) setOpen(false);
    else {
      group?.setOpenId(null);
      onPress?.();
    }
  };

  return (
    <View testID={testID} style={{ borderRadius: t.radius.lg, overflow: 'hidden' }}>
      <Animated.View style={[styles.actions, { width, opacity: x.interpolate({ inputRange: [-12, 0], outputRange: [1, 0], extrapolate: 'clamp' }) }]} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
        {actions.map((a, i) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            testID={testID ? `${testID}-action-${i}` : undefined}
            onFocus={() => setOpen(true)}
            onPress={() => {
              setOpen(false);
              a.onPress();
            }}
            style={[styles.action, { backgroundColor: a.color ?? (i === actions.length - 1 && actions.length > 1 ? t.c.danger : t.c.info) }]}
          >
            {a.icon ? <View style={{ marginBottom: 2 }}>{typeof a.icon === 'string' ? <Icon name={a.icon as IconName} size={20} color={t.c.onAccent} /> : a.icon}</View> : null}
            <Text style={[t.type.label, { color: t.c.onAccent }]}>{a.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
      <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: x }] }}>
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityHint="向左滑可顯示更多動作"
          accessibilityActions={[{ name: 'activate' }, { name: 'magicTap', label: '顯示動作' }]}
          onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'magicTap' ? setOpen(!open) : handlePress())}
          onPress={handlePress}
          testID={testID ? `${testID}-card` : undefined}
          style={[
            styles.card,
            { backgroundColor: t.c.surface, borderColor: t.c.border, borderRadius: t.radius.lg, minHeight: t.size.row },
          ]}
        >
          {children}
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** 清單上方的提示 */
export function SwipeHint({ text = '向左滑可編輯或刪除' }: { text?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Icon name="swipe" size={14} color={t.c.muted} />
      <Text style={[t.type.caption, { color: t.c.muted }]}>{text.replace(/^←\s*/, '')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' },
});
