import { View } from 'react-native';
import { Chip } from '../../../components';
import { useTheme } from '../../../theme';

export type LedgerScopeValue = 'shared' | 'personal';

/**
 * 家計簿「家庭共用／我的個人帳」切換（issue 234）：用 Chip，不再在模組分頁下再疊一條分段切換。
 * testID 沿用 `${testID}-shared`／`${testID}-personal`。
 */
export function LedgerScope({ value, onChange, testID }: { value: LedgerScopeValue; onChange: (v: LedgerScopeValue) => void; testID: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="帳本" testID={testID} style={{ flexDirection: 'row', gap: t.space[2] }}>
      <Chip role="radio" icon="family" label="家庭共用" selected={value === 'shared'} onPress={() => onChange('shared')} testID={`${testID}-shared`} />
      <Chip role="radio" icon="lock" label="我的個人帳" selected={value === 'personal'} onPress={() => onChange('personal')} testID={`${testID}-personal`} />
    </View>
  );
}
