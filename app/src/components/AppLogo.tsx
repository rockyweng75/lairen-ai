import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors } from '../theme/tokens';

/**
 * 產品 logo「家的對話」：門是對話框（寫入前會先確認的助手），右上小圓點是生活資訊。
 * 品牌色固定（深淺色模式相同），全部取自 tokens：倉管綠、白、家計金（深色版，亮度夠）。
 * 與 app/assets 的圖示同一份設計（scripts/brand-assets.js 產生）。
 */
const BRAND = { bg: colors.light.inventory, house: colors.light.surface, accent: colors.dark.ledger };

export function AppLogo({ size = 96, background = true }: { size?: number; background?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel="家說 logo">
      {background ? <Rect width={512} height={512} rx={112} fill={BRAND.bg} /> : null}
      <Path d="M256 122 L396 232 V372 a24 24 0 0 1 -24 24 H140 a24 24 0 0 1 -24 -24 V232 Z" fill={BRAND.house} stroke={BRAND.house} strokeWidth={12} strokeLinejoin="round" />
      <Path d="M206 276 h100 a22 22 0 0 1 22 22 v40 a22 22 0 0 1 -22 22 h-46 l-30 26 v-26 h-24 a22 22 0 0 1 -22 -22 v-40 a22 22 0 0 1 22 -22 z" fill={BRAND.bg} />
      <Circle cx={232} cy={318} r={10} fill={BRAND.house} />
      <Circle cx={268} cy={318} r={10} fill={BRAND.house} />
      <Circle cx={304} cy={318} r={10} fill={BRAND.accent} />
      <Circle cx={372} cy={150} r={26} fill={BRAND.accent} />
    </Svg>
  );
}
