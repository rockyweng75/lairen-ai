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
/** 卡片右側露出的疊層寬度（提示後面藏著動作） */
export const SWIPE_PEEK = 8;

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
  /** 卡片右緣讓出疊層，展開時少移這段，動作區剛好貼齊卡片 */
  const travel = width - SWIPE_PEEK;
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
    animateTo(open ? -travel : 0);
  }, [open, travel, animateTo]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: () => {
          dragged.current = true;
          x.stopAnimation();
        },
        onPanResponderMove: (_, g) => x.setValue(Math.min(0, Math.max(-travel, base.current + g.dx))),
        onPanResponderRelease: (_, g) => {
          const shouldOpen = open ? g.dx < SWIPE_THRESHOLD : -g.dx > SWIPE_THRESHOLD;
          setOpen(shouldOpen);
          animateTo(shouldOpen ? -travel : 0);
          setTimeout(() => (dragged.current = false), 0);
        },
        onPanResponderTerminate: () => {
          animateTo(open ? -travel : 0);
          dragged.current = false;
        },
      }),
    [open, travel, setOpen, animateTo, x],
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
      {/* 疊層：卡片後面錯開一層，像抽屜可以拉開；開始滑動就淡出 */}
      <Animated.View
        pointerEvents="none"
        style={[styles.under, { right: 0, width: SWIPE_PEEK + t.radius.lg, borderRadius: t.radius.lg, backgroundColor: t.c.surfaceSubtle, borderColor: t.c.border, opacity: x.interpolate({ inputRange: [-12, 0], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
      />
      <Animated.View {...responder.panHandlers} style={{ marginRight: SWIPE_PEEK, transform: [{ translateX: x }] }}>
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
          {/* 握把：右側兩條淡色直線，提示可以拖動 */}
          <View pointerEvents="none" style={styles.grip}>
            <View style={[styles.gripBar, { backgroundColor: t.c.fieldBorder }]} />
            <View style={[styles.gripBar, { backgroundColor: t.c.fieldBorder }]} />
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // userSelect: 'none'：網頁版拖過文字會開始選取並中斷滑動
  card: { borderWidth: 1, paddingVertical: 10, paddingLeft: 14, paddingRight: 18, justifyContent: 'center', userSelect: 'none' },
  under: { position: 'absolute', top: 6, bottom: 6, borderWidth: 1 },
  grip: { position: 'absolute', right: 5, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 2 },
  gripBar: { width: 2, height: 16, borderRadius: 1 },
});
