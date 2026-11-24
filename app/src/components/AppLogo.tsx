import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { APP_NAME } from '@home/shared';
import { colors } from '../theme/tokens';

/**
 * 產品 logo「單片眼鏡管家」：圓臉＋八字翹鬍＋燕尾服 V 領＋金色領結與單片眼鏡（喊一聲「來人啊」就到的管家）。
 * 品牌色固定（深淺色模式相同），全部取自 tokens：倉管綠（底）、深綠（燕尾服）、白、家計金（深色版）。
 * 與 app/assets 的圖示同一份設計（scripts/brand-assets.js 產生）。
 */
const BRAND = { bg: colors.light.inventory, suit: colors.light.inventoryStrong, white: colors.light.surface, gold: colors.dark.ledger };

export const LOGO_PATHS = {
  body: 'M150 412 V330 a106 92 0 0 1 212 0 V412 Z',
  lapel: 'M206 254 L256 346 L306 254 L334 262 L282 412 H230 L178 262 Z',
  shirt: 'M226 252 L256 318 L286 252 Z',
  stache: 'M0 -6 C-14 -18 -40 -16 -52 -2 C-60 6 -70 6 -76 -4 C-74 14 -56 22 -38 16 C-22 11 -10 4 0 6 C10 4 22 11 38 16 C56 22 74 14 76 -4 C70 6 60 6 52 -2 C40 -16 14 -18 0 -6 Z',
  bowWing: 'M-58 -30 Q-62 -38 -52 -36 L-12 -14 V14 L-52 36 Q-62 38 -58 30 Z',
  chain: 'M296 162 Q312 196 300 230',
};

export function AppLogo({ size = 96, background = true }: { size?: number; background?: boolean }) {
  const P = LOGO_PATHS;
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel={`${APP_NAME} logo`}>
      {background ? <Rect width={512} height={512} rx={112} fill={BRAND.bg} /> : null}
      <Path d={P.body} fill={BRAND.white} />
      <Path d={P.lapel} fill={BRAND.suit} />
      <Path d={P.shirt} fill={BRAND.white} />
      <Circle cx={256} cy={166} r={66} fill={BRAND.white} />
      <Circle cx={280} cy={152} r={18} fill="none" stroke={BRAND.gold} strokeWidth={7} />
      <Path d={P.chain} fill="none" stroke={BRAND.gold} strokeWidth={4} />
      <Path d={P.stache} transform="translate(256 190) scale(0.6)" fill={BRAND.bg} />
      <Path d={P.bowWing} transform="translate(256 262) scale(0.62)" fill={BRAND.gold} stroke={BRAND.gold} strokeWidth={10} strokeLinejoin="round" />
      <Path d={P.bowWing} transform="translate(256 262) scale(-0.62 0.62)" fill={BRAND.gold} stroke={BRAND.gold} strokeWidth={10} strokeLinejoin="round" />
      <Rect x={246.08} y={249.6} width={19.84} height={24.8} rx={6.2} fill={BRAND.gold} />
    </Svg>
  );
}
