import { searchStations, stationName, stationsOf, TRA_COUNTIES, type LifeRail, type RailKind } from '@home/shared';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, Notice, SegmentedControl } from '../components';
import { Icon } from '../components/Icon';
import { useTheme } from '../theme';

const uid = () => Math.random().toString(36).slice(2, 10);
type Field = 'from' | 'to';

/**
 * 新增常用路線：台鐵全部 244 站（依縣市分組、可搜尋站名，台／臺不分）、高鐵 12 站。
 * 先選起站，選好自動跳到迄站；可對調。
 */
export function RailSheet({ visible, hasTdxKey, onClose, onSave }: { visible: boolean; hasTdxKey: boolean; onClose: () => void; onSave: (r: LifeRail) => void }) {
  const t = useTheme();
  const [kind, setKind] = useState<RailKind>('TRA');
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [active, setActive] = useState<Field>('from');
  const [query, setQuery] = useState('');
  const [county, setCounty] = useState<string>(TRA_COUNTIES[1]);
  const [error, setError] = useState<string | null>(null);

  const reset = () => { setFrom(null); setTo(null); setActive('from'); setQuery(''); setError(null); };
  const list = useMemo(() => {
    if (query.trim()) return searchStations(kind, query);
    return kind === 'TRA' ? stationsOf('TRA').filter((s) => s.county === county) : stationsOf('THSR');
  }, [kind, query, county]);

  const pick = (id: string) => {
    setError(null);
    setQuery('');
    if (active === 'from') { setFrom(id); if (!to) setActive('to'); } else setTo(id);
  };

  const field = (f: Field, label: string, value: string | null) => {
    const on = active === f;
    return (
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setActive(f)} testID={`rail-field-${f}`}
        style={{ flex: 1, padding: t.space[3], borderRadius: t.radius.lg, borderWidth: 2, borderColor: on ? t.accent : t.c.border, backgroundColor: on ? t.c.lifeTint : t.c.surface, gap: 2 }}>
        <Text style={[t.type.caption, { color: t.c.muted }]}>{label}</Text>
        <Text style={[t.type.bodyStrong, { color: value ? t.c.ink : t.c.muted }]} numberOfLines={1}>{value ? stationName(kind, value) : '選擇車站'}</Text>
      </Pressable>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={() => { reset(); onClose(); }} title="新增常用路線" testID="rail-sheet"
      footer={<Button label="儲存" block onPress={() => {
        if (!from || !to) { setError('請選擇起站與迄站'); return; }
        if (from === to) { setError('起站和迄站不能相同'); return; }
        onSave({ id: uid(), kind, from, to });
        reset();
      }} testID="rail-save" />}>
      <SegmentedControl value={kind} options={[{ value: 'TRA', label: '台鐵' }, { value: 'THSR', label: '高鐵' }]} onChange={(k) => { setKind(k); reset(); }} testID="rail-kind" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        {field('from', '起站', from)}
        <Pressable accessibilityRole="button" accessibilityLabel="對調起站與迄站" onPress={() => { setFrom(to); setTo(from); }} hitSlop={8} testID="rail-swap"
          style={{ padding: t.space[2], borderRadius: t.radius.pill, backgroundColor: t.c.surfaceSubtle }}>
          <Icon name="repeat" size={18} color={t.c.ink2} />
        </Pressable>
        {field('to', '迄站', to)}
      </View>
      <FormField label={active === 'from' ? '搜尋起站' : '搜尋迄站'} value={query} onChangeText={setQuery} placeholder="輸入站名，例如 汐止" autoCorrect={false} testID="rail-search" />
      {kind === 'TRA' && !query.trim() ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }} keyboardShouldPersistTaps="handled">
          {TRA_COUNTIES.map((c) => <Chip key={c} role="radio" label={c} selected={county === c} onPress={() => setCounty(c)} testID={`rail-county-${c}`} />)}
        </ScrollView>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {list.map((st) => {
          const chosen = (active === 'from' ? from : to) === st.id;
          return <Chip key={st.id} role="radio" label={query.trim() && st.county ? `${st.name}・${st.county}` : st.name} selected={chosen} onPress={() => pick(st.id)} testID={`station-${st.name}`} />;
        })}
        {!list.length ? <Text style={[t.type.caption, { color: t.c.muted }]}>找不到「{query.trim()}」，換個字試試。</Text> : null}
      </View>
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        {kind === 'THSR'
          ? hasTdxKey ? '高鐵時刻表使用 TDX，一天抓一次。' : '高鐵時刻表需要 TDX 金鑰（下方「選用金鑰」）。'
          : hasTdxKey ? '台鐵時刻表使用 TDX，一天抓一次。' : '台鐵時刻表使用台鐵官方每日時刻表，不需要金鑰；一天下載一次（約 2 MB）。'}
      </Text>
      {error ? <Notice text={error} /> : null}
    </BottomSheet>
  );
}
