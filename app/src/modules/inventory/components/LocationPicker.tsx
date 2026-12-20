import { locationPath } from '@home/shared';
import { Text, View } from 'react-native';
import { Chip } from '../../../components';
import { locationNodes } from '../data';
import { useSession } from '../../../data/session';
import { useTheme } from '../../../theme';

/** 位置單選：以 chip 列出（不使用下拉選單） */
export function LocationPicker({ label, value, onChange, allowNone = true, exclude, testID }: { label: string; value: string | null; onChange: (id: string | null) => void; allowNone?: boolean; exclude?: Set<string>; testID?: string }) {
  const t = useTheme();
  const { sync } = useSession();
  const nodes = locationNodes(sync).filter((n) => !exclude?.has(n.id));
  return (
    <View style={{ gap: t.space[1] }} testID={testID} accessibilityRole="radiogroup">
      <Text style={[t.type.label, { color: t.c.ink2 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {allowNone ? <Chip role="radio" label="未指定" selected={value === null} onPress={() => onChange(null)} /> : null}
        {nodes.map((n) => (
          <Chip key={n.id} role="radio" label={locationPath(nodes, n.id)} selected={value === n.id} onPress={() => onChange(n.id)} testID={testID ? `${testID}-${n.name}` : undefined} />
        ))}
      </View>
      {!nodes.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>還沒有位置，可到「位置」新增。</Text> : null}
    </View>
  );
}
