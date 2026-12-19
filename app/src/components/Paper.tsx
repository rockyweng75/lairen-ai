import { ReactNode, useEffect, useState } from 'react';
import { AccessibilityInfo, PixelRatio, Text, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme, type Theme } from '../theme';

/**
 * 主紙（issue 225）：便條紙風格，每個模組一種「家裡會出現的紙」，只放在每頁最上方。
 * note 便條＋磁鐵（居家倉管）、receipt 發票收據（家計簿）、notepad 線圈記事本（家庭計劃）、
 * tag 保養吊牌（車輛管理）、clipping 剪報（生活資訊）、polaroid 拍立得（寵物）。
 */
export type PaperVariant = 'note' | 'receipt' | 'notepad' | 'tag' | 'clipping' | 'polaroid';

export const PAPER_VARIANTS: readonly PaperVariant[] = ['note', 'receipt', 'notepad', 'tag', 'clipping', 'polaroid'];

/** 預設歪斜角度（度）：最多 2 度；收據與記事本平放 */
export const PAPER_TILT: Record<PaperVariant, number> = { note: -1.5, receipt: 0, notepad: 0, tag: 1.5, clipping: -1, polaroid: -2 };

/** 字級放大到這個倍率以上就不歪斜（大字模式） */
export const PAPER_TILT_MAX_FONT_SCALE = 1.3;

/** 是否允許歪斜：減少動態效果或大字模式時取消（純函式，方便測試） */
export function paperTiltAllowed(reduceMotion: boolean, fontScale: number): boolean {
  return !reduceMotion && fontScale < PAPER_TILT_MAX_FONT_SCALE;
}

export function usePaperTilt(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void (AccessibilityInfo.isReduceMotionEnabled?.() ?? Promise.resolve(false)).then((v) => { if (alive) setReduce(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => setReduce(!!v));
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  return paperTiltAllowed(reduce, PixelRatio.getFontScale());
}

const paperBg = (t: Theme, v: PaperVariant): string => ({
  note: t.c.paperNote, receipt: t.c.paperReceipt, notepad: t.c.paperNotepad, tag: t.c.paperTag, clipping: t.c.paperClipping, polaroid: t.c.paperPolaroid,
})[v];

/** 記事本橫線間距 */
const LINE = 24;
const ZIG = 10;

export function Paper({ variant, children, accent, pageBg, caption, tilt, lines = true, testID, style }: {
  variant: PaperVariant;
  children: ReactNode;
  /** 磁鐵顏色（便條）；預設模組主色 */
  accent?: string;
  /** 頁面底色：收據鋸齒、吊牌孔要挖成這個顏色；預設 bg */
  pageBg?: string;
  /** 拍立得下緣的手寫說明 */
  caption?: string;
  /** 記事本畫橫線（內容自帶格線時關掉，例如月曆） */
  lines?: boolean;
  /** 覆寫歪斜角度；0 = 平放 */
  tilt?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const tiltOn = usePaperTilt();
  const [h, setH] = useState(0);
  const [w, setW] = useState(0);
  const deg = tiltOn ? (tilt ?? PAPER_TILT[variant]) : 0;
  const hole = pageBg ?? t.c.bg;
  const onLayout = (e: LayoutChangeEvent) => { setH(e.nativeEvent.layout.height); setW(e.nativeEvent.layout.width); };

  const base: ViewStyle = { backgroundColor: paperBg(t, variant), padding: t.space[4], gap: t.space[2] };
  const shape: Record<PaperVariant, ViewStyle> = {
    note: { borderRadius: 4, paddingTop: t.space[5], ...t.shadow.paper },
    receipt: { borderRadius: 2, paddingBottom: t.space[4] + ZIG, ...t.shadow.paper },
    notepad: { borderRadius: 6, borderWidth: 1, borderColor: t.c.border, paddingTop: t.space[6] },
    tag: { borderTopLeftRadius: 6, borderBottomLeftRadius: 6, borderTopRightRadius: 22, borderBottomRightRadius: 22, paddingLeft: 40, ...t.shadow.paper },
    clipping: { borderRadius: 2, paddingTop: t.space[5] },
    polaroid: { borderRadius: 2, padding: t.space[3], paddingBottom: caption ? t.space[2] : t.space[6], ...t.shadow.paper },
  };

  return (
    <View testID={testID} onLayout={onLayout} style={[base, shape[variant], deg ? { transform: [{ rotate: `${deg}deg` }] } : null, style]}>
      {variant === 'notepad' && lines && h > 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
          {Array.from({ length: Math.max(0, Math.floor((h - 46) / LINE)) }, (_, i) => (
            <View key={i} style={{ position: 'absolute', left: 0, right: 0, top: 46 + i * LINE, height: 1, backgroundColor: t.c.paperNotepadLine }} />
          ))}
        </View>
      ) : null}
      {children}
      {variant === 'polaroid' && caption ? <Text style={[t.type.handBody, { color: t.c.paperInk, textAlign: 'center' }]} testID={testID ? `${testID}-caption` : undefined}>{caption}</Text> : null}

      {/* 裝飾：不給輔助工具讀 */}
      {variant === 'note' ? (
        <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: -9, alignSelf: 'center', left: '50%', marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: accent ?? t.accent }} testID={testID ? `${testID}-magnet` : undefined} />
      ) : null}
      {variant === 'notepad' && w > 0 ? (
        <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: -5, left: t.space[3], right: t.space[3], flexDirection: 'row', justifyContent: 'space-between' }}>
          {Array.from({ length: Math.max(2, Math.floor((w - t.space[3] * 2) / 18)) }, (_, i) => (
            <View key={i} style={{ width: 7, height: 12, borderRadius: 4, backgroundColor: t.c.paperRing }} />
          ))}
        </View>
      ) : null}
      {variant === 'receipt' && w > 0 ? (
        <View pointerEvents="none" aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: -ZIG / 2, height: ZIG, flexDirection: 'row', overflow: 'hidden' }}>
          {Array.from({ length: Math.ceil(w / ZIG) + 1 }, (_, i) => (
            <View key={i} style={{ width: ZIG, height: ZIG, backgroundColor: hole, transform: [{ rotate: '45deg' }], marginTop: ZIG / 2 }} />
          ))}
        </View>
      ) : null}
      {variant === 'tag' ? (
        // issue 246：綁繩＋粗邊金屬圈，避免看起來像沒勾選的單選鈕
        <>
          <View pointerEvents="none" aria-hidden testID={testID ? `${testID}-string` : undefined} style={{ position: 'absolute', left: -12, top: '50%', marginTop: 2, width: 34, height: 3, borderRadius: 2, backgroundColor: t.c.paperTagEdge, transform: [{ rotate: '-24deg' }] }} />
          <View pointerEvents="none" aria-hidden style={{ position: 'absolute', left: 13, top: '50%', marginTop: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: hole, borderWidth: 4, borderColor: t.c.paperTagEdge }} />
        </>
      ) : null}
      {variant === 'clipping' ? (
        <>
          <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: -8, left: t.space[4], width: 52, height: 16, backgroundColor: t.c.paperTape, opacity: 0.85, transform: [{ rotate: '-8deg' }] }} />
          <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: -8, right: t.space[4], width: 52, height: 16, backgroundColor: t.c.paperTape, opacity: 0.85, transform: [{ rotate: '8deg' }] }} />
        </>
      ) : null}
    </View>
  );
}

/** 主紙上的文字：手寫感字體＋紙上墨色。數字、金額請用一般字級（PaperText kind="number"） */
export function PaperText({ kind = 'body', children, style, testID, numberOfLines }: {
  kind?: 'display' | 'title' | 'body' | 'muted' | 'number' | 'label';
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  testID?: string;
  numberOfLines?: number;
}) {
  const t = useTheme();
  const s: Record<NonNullable<typeof kind>, TextStyle> = {
    display: { ...t.type.handDisplay, color: t.c.paperInk },
    title: { ...t.type.handTitle, color: t.c.paperInk },
    body: { ...t.type.handBody, color: t.c.paperInk },
    muted: { ...t.type.caption, color: t.c.paperMuted },
    label: { ...t.type.label, color: t.c.paperMuted },
    number: { ...t.type.display, color: t.c.paperInk },
  };
  return <Text style={[s[kind], style]} testID={testID} numberOfLines={numberOfLines}>{children}</Text>;
}
