import { lastOilChange, oilChanges, oilChangeText, type FuelKey, type OilPrice, type OilView } from '@home/shared';
import { Text, View } from 'react-native';
import { Icon } from '../../../components/Icon';
import { useTheme } from '../../../theme';

const md = (d: string) => d.slice(5).replace('-', '/');
const signed = (d: number) => `${d > 0 ? '+' : ''}${d}`;

/**
 * 油價漲還是跌：一句話（「汽油漲 0.2 元、柴油跌 0.1 元」「不調整」），漲用警示色、跌用綠色；
 * 不調整時附上次調整的日期與幅度。汽油以常用油品為準（沒設定或常用柴油時用 95）。
 */
export function OilTrend({ view, hist, fuel }: { view: OilView | null; hist: OilPrice[]; fuel: FuelKey | null }) {
  const t = useTheme();
  if (!view) return null;
  const c = oilChanges(view, fuel);
  const text = oilChangeText(c);
  const when = view.upcoming ? '下週' : '本週';
  if (!text) return <Text style={[t.type.caption, { color: t.c.muted }]} testID="oil-trend-unknown">還沒有前一週的牌價可以比較。</Text>;
  const up = c.gasoline?.direction === 'up' || c.diesel?.direction === 'up';
  const down = !up && (c.gasoline?.direction === 'down' || c.diesel?.direction === 'down');
  const color = up ? t.c.warning : down ? t.c.inventory : t.c.ink2;
  const gas = c.gasoline?.fuel ?? '95';
  const lastGas = text === '不調整' ? lastOilChange(hist, gas) : null;
  const lastDiesel = text === '不調整' ? lastOilChange(hist, 'diesel') : null;
  return (
    <View style={{ gap: 2 }} testID="oil-trend">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }}>
        {up || down ? <Icon name={up ? 'up' : 'down'} size={18} color={color} /> : null}
        <Text style={[t.type.bodyStrong, { color }]} accessibilityLabel={`${when}油價${text}`}>{when}{text}</Text>
      </View>
      {lastGas || lastDiesel ? (
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="oil-last-change">
          上次調整：{[lastGas ? `${md(lastGas.effective)} 汽油 ${signed(lastGas.diff)}` : null, lastDiesel ? `${md(lastDiesel.effective)} 柴油 ${signed(lastDiesel.diff)}` : null].filter(Boolean).join('、')} 元
        </Text>
      ) : null}
    </View>
  );
}
