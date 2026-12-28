import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { APP_NAME } from '@home/shared';
import { colors } from '../theme/tokens';

/**
 * 產品 logo「貓頭鷹管家」：倉鴞的白色心形臉＋大頭小身體，戴金色單片眼鏡與領結（夜裡也醒著、幫家裡看著的管家）。
 * 手繪墨線風格：芥末黃色塊往右下錯開 2.5，再描深色外框。
 * 品牌色固定（深淺色模式相同），全部取自 tokens：brand-paper（底）、brand-ink（墨線）、brand-gold（羽毛與配件）、白（臉）。
 * 與 app/assets 的圖示同一份設計（scripts/brand-assets.js 產生）；圖示另加手繪抖動濾鏡，react-native-svg 不支援該濾鏡，App 內以乾淨線條顯示。
 */
const BRAND = { paper: colors.light.brandPaper, ink: colors.light.brandInk, gold: colors.light.brandGold, white: colors.light.surface };

/** viewBox 0 0 100 100；與 scripts/brand-assets.js 相同 */
export const LOGO_PATHS = {
  head: 'M16 44 C16 26 30 14 50 14 C70 14 84 26 84 44 C84 60 70 68 50 68 C30 68 16 60 16 44 Z',
  heart: 'M50 27 C43 17 22 18 22 38 C22 53 37 63 50 66 C63 63 78 53 78 38 C78 18 57 17 50 27 Z',
  body: 'M34 62 C34 76 40 88 50 88 C60 88 66 76 66 62 Z',
  feet: 'M44 87 L42 92 M44 87 L46 92 M56 87 L54 92 M56 87 L58 92',
  wings: 'M37 70 C40 74 41 80 40 84 M63 70 C60 74 59 80 60 84',
  beak: 'M46 46 L54 46 L50 56 Z',
  chain: 'M70 43 C74 50 72 56 76 62',
  bow: 'M43 65.5 L50 70 L43 74.5 Z M57 65.5 L50 70 L57 74.5 Z',
};
const OFFSET = 'translate(2.5 2.5)';
/* 內容中心約在 (50, 53)，縮成 0.92 置中（與 brand-assets.js 的 art(0.92) 相同） */

export function AppLogo({ size = 96, background = true }: { size?: number; background?: boolean }) {
  const P = LOGO_PATHS;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel={`${APP_NAME} logo`}>
      {background ? <Rect width={100} height={100} rx={22} fill={BRAND.paper} /> : null}
      <G transform="translate(50 50) scale(0.92) translate(-50 -53)" fill="none" stroke={BRAND.ink} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
        <Path d={P.feet} strokeWidth={2.2} />
        <Path d={P.body} fill={BRAND.gold} stroke="none" transform={OFFSET} />
        <Path d={P.body} />
        <Path d={P.wings} strokeWidth={2} />
        <Path d={P.head} fill={BRAND.gold} stroke="none" transform={OFFSET} />
        <Path d={P.head} />
        <Path d={P.heart} fill={BRAND.white} strokeWidth={2.4} />
        <Circle cx={38} cy={40} r={4} fill={BRAND.ink} stroke="none" />
        <Circle cx={62} cy={40} r={4} fill={BRAND.ink} stroke="none" />
        <Circle cx={39.4} cy={38.6} r={1.2} fill={BRAND.white} stroke="none" />
        <Circle cx={63.4} cy={38.6} r={1.2} fill={BRAND.white} stroke="none" />
        <Path d={P.beak} fill={BRAND.gold} strokeWidth={1.8} />
        <Circle cx={62} cy={40} r={8} stroke={BRAND.gold} strokeWidth={3} />
        <Path d={P.chain} strokeWidth={1.6} strokeDasharray="2 2.2" />
        <Path d={P.bow} fill={BRAND.gold} strokeWidth={2.2} />
      </G>
    </Svg>
  );
}
