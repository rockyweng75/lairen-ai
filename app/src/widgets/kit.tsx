import { TextWidget } from 'react-native-android-widget';
import { deepLink } from '../data/widgets';

/**
 * 桌面小工具的共用零件（issue 248）：核心與模組的小工具畫面都用這裡的開啟連結與文字，排版一致。
 */
export const open = (path: string) => ({ clickAction: 'OPEN_URI' as const, clickActionData: { uri: deepLink(path) } });

export function Txt({ text, size, color, bold, lines = 1, align }: { text: string; size: number; color: `#${string}`; bold?: boolean; lines?: number; align?: 'left' | 'center' | 'right' }) {
  return <TextWidget text={text} maxLines={lines} truncate="END" style={{ fontSize: size, color, fontWeight: bold ? '700' : '400', textAlign: align }} />;
}
