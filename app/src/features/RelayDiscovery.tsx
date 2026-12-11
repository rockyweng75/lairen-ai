import { normalizePairCode, type FoundRelay } from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Badge, Button, FormField } from '../components';
import { Icon } from '../components/Icon';
import { useTheme } from '../theme';

/**
 * issue 105-B「家裡找到的伺服器」：搜尋區網廣播的中繼，點選後輸入設定網頁上的 8 碼配對碼。
 * 同一個 Wi-Fi 上的人也能廣播假的中繼，所以一定要配對碼，並提示核對中繼代號。
 */
export function RelayDiscovery({ discover, busy, onConnect }: { discover: () => Promise<FoundRelay[]>; busy: boolean; onConnect: (url: string, code: string) => void }) {
  const t = useTheme();
  const [state, setState] = useState<'searching' | 'done' | 'failed'>('searching');
  const [list, setList] = useState<FoundRelay[]>([]);
  const [picked, setPicked] = useState<FoundRelay | null>(null);
  const [code, setCode] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const search = useCallback(() => {
    setState('searching');
    discover()
      .then((l) => { if (!alive.current) return; setList(l); setState('done'); if (l.length === 1) setPicked(l[0]); })
      .catch(() => { if (alive.current) setState('failed'); });
  }, [discover]);
  useEffect(() => { search(); }, [search]);
  const valid = normalizePairCode(code);
  return (
    <View style={{ gap: t.space[2] }} testID="relay-discovery">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>家裡找到的伺服器</Text>
        {state === 'searching' ? <ActivityIndicator size="small" color={t.accent} /> : <Button label="重新搜尋" size="sm" variant="outline" onPress={search} testID="relay-discover-again" />}
      </View>
      {state === 'searching' ? <Text style={[t.type.caption, { color: t.c.muted }]}>搜尋家裡網路中…</Text> : null}
      {state === 'failed' ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="relay-discover-failed">無法搜尋家裡網路，請確認已連上家裡的 Wi-Fi，或改用掃描 QR Code。</Text> : null}
      {state === 'done' && !list.length ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="relay-discover-none">沒有找到。NAS 要用 host 網路才找得到（見教學），或改用掃描 QR Code。</Text> : null}
      {list.map((r) => {
        const on = picked?.id === r.id;
        return (
          <Pressable key={r.id} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => setPicked(r)} testID={`relay-found-${r.id}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.md, borderWidth: on ? 2 : 1, borderColor: on ? t.accent : t.c.divider, minHeight: t.size.touch }}>
            <Icon name="server" size={20} color={on ? t.accent : t.c.ink2} />
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>中繼代號 {r.id}</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{r.url}{r.version ? `・版本 ${r.version}` : ''}</Text>
            </View>
            {r.outdated ? <Badge label="需更新" tone="warning" /> : null}
          </Pressable>
        );
      })}
      {picked ? (
        <View style={{ gap: t.space[2] }}>
          <Text style={[t.type.caption, { color: t.c.muted }]}>在 NAS 設定網頁（{picked.url}/setup）核對中繼代號是 {picked.id}，輸入上面的配對碼。</Text>
          <FormField label="配對碼（8 碼）" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={10} placeholder="ABCD2345" testID="relay-found-code" />
          <Button label="配對並開始同步" block loading={busy} disabled={!valid} onPress={() => valid && onConnect(picked.url, valid)} testID="relay-found-connect" />
        </View>
      ) : null}
    </View>
  );
}
