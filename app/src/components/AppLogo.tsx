import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { APP_NAME, LOGO_PATHS, LOGO_SHIFT } from '@home/shared';
import { colors } from '../theme/tokens';

/**
 * 產品 logo「貓頭鷹管家」：倉鴞的白色心形臉＋大頭小身體，戴金色單片眼鏡與領結（夜裡也醒著、幫家裡看著的管家）。
 * 手繪墨線風格：芥末黃色塊往右下錯開 2.5，再描深色外框。
 * 品牌色固定（深淺色模式相同），全部取自 tokens：brand-paper（底）、brand-ink（墨線）、brand-gold（羽毛與配件）、白（臉）。
 * 路徑在 @home/shared logoArt，與 app/assets 的圖示共用（scripts/brand-assets.js 產生）；圖示另加手繪抖動濾鏡，react-native-svg 不支援該濾鏡，App 內以乾淨線條顯示。
 */
const BRAND = { paper: colors.light.brandPaper, ink: colors.light.brandInk, gold: colors.light.brandGold, white: colors.light.surface };

const OFFSET = `translate(${LOGO_SHIFT} ${LOGO_SHIFT})`;
/* 內容中心約在 (50, 53)，縮成 0.92 置中（與 logoArtSvg 預設相同） */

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
