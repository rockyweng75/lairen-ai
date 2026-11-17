import type { WidgetData } from '../data/widgets';

/**
 * 桌面小工具橋接（網頁版與 iOS：不做事）。
 * Android 版在 bridge.android.ts，只有 Android 打包才會載入 react-native-android-widget。
 */
export function refreshWidgets(_data: WidgetData): void {}
