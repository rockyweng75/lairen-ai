import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, FormField, SegmentedControl } from '../../components';
import { dataSourceLicenses, LICENSE_PACKAGES, licenseTextOf, searchLicenses, type LicensePackage } from '../../data/legal';
import { LegalMarkdown } from '../../features/LegalMarkdown';
import { useTheme } from '../../theme';

type Tab = 'packages' | 'data';

/**
 * 開放原始碼授權（#90）：建置時從 package-lock.json 與 node_modules 產生（app/scripts/gen-licenses.js），
 * 可搜尋套件名稱或授權、點開看全文；另列生活資訊等公開資料的來源與授權。
 */
export default function Licenses() {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('packages');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<LicensePackage | null>(null);
  const list = useMemo(() => searchLicenses(LICENSE_PACKAGES, query), [query]);
  const sources = useMemo(() => dataSourceLicenses(), []);
  const text = open ? licenseTextOf(open) : null;

  const header = (
    <View style={{ gap: t.space[3], paddingBottom: t.space[2] }}>
      <BackHeader title="開放原始碼授權" />
      <SegmentedControl<Tab> value={tab} onChange={setTab} options={[{ value: 'packages', label: `套件（${LICENSE_PACKAGES.length}）` }, { value: 'data', label: '公開資料' }]} testID="licenses-tab" />
      {tab === 'packages' ? (
        <>
          <Text style={[t.type.caption, { color: t.c.muted }]}>來人 AI 使用了以下開放原始碼套件，依各自的授權條款使用。點一下查看授權全文。</Text>
          <FormField label="搜尋套件或授權" value={query} onChangeText={setQuery} autoCapitalize="none" placeholder="例：react、MIT" testID="licenses-search" />
          <Text style={[t.type.caption, { color: t.c.muted }]} testID="licenses-count">{query.trim() ? `找到 ${list.length} 個套件` : `共 ${list.length} 個套件`}</Text>
        </>
      ) : (
        <Text style={[t.type.caption, { color: t.c.muted }]}>生活資訊直接從手機向下列來源下載公開資料，僅供參考，以官方公告為準。</Text>
      )}
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      {tab === 'packages' ? (
        <FlatList
          data={list}
          keyExtractor={(p) => `${p.name}@${p.version}`}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[2] }}
          initialNumToRender={30}
          ListEmptyComponent={<Text style={[t.type.body, { color: t.c.muted }]} testID="licenses-empty">找不到符合的套件</Text>}
          renderItem={({ item: p }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${p.name} ${p.version}，${p.license}`}
              onPress={() => setOpen(p)}
              testID={`license-${p.name}`}
              style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: t.space[2], paddingHorizontal: t.space[3], justifyContent: 'center', gap: t.space[1] }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text numberOfLines={1} style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{p.name}</Text>
                <Badge label={p.license} tone={p.kind === 'strong' || p.kind === 'weak' ? 'warning' : 'neutral'} />
              </View>
              <Text style={[t.type.caption, { color: t.c.muted }]}>{p.version}</Text>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={sources}
          keyExtractor={(s) => s.id}
          ListHeaderComponent={header}
          contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], gap: t.space[2] }}
          renderItem={({ item: s }) => (
            <View testID={`source-${s.id}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, padding: t.space[3], gap: t.space[1] }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{s.name}</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{s.provider}</Text>
              <Text style={[t.type.caption, { color: t.c.ink2 }]}>{`授權：${s.licenseName}`}</Text>
              {s.license !== s.licenseName ? <Text style={[t.type.caption, { color: t.c.muted }]}>{s.license}</Text> : null}
              {s.attributionText ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>{`標示：${s.attributionText}`}</Text> : null}
              <Text style={[t.type.caption, { color: t.c.ink2 }]} testID={`source-${s.id}-processing`}>{`App 的處理：${s.processing}`}</Text>
              <Text style={[t.type.micro, { color: t.c.muted }]}>{`查證日期：${s.checkedAt}${s.active ? '' : '・目前暫停連線'}`}</Text>
              <LegalMarkdown source={[...(s.licenseUrl ? [s.licenseUrl] : []), ...s.docs].map((d) => `- <${d}>`).join('\n')} />
            </View>
          )}
        />
      )}
      <BottomSheet visible={!!open} onClose={() => setOpen(null)} title={open ? `${open.name} ${open.version}` : ''} testID="license-sheet" footer={<Button label="關閉" block onPress={() => setOpen(null)} />}>
        {open ? (
          <View style={{ gap: t.space[2] }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="license-sheet-name">{`授權：${open.license}`}</Text>
            {text
              ? <Text selectable style={[t.type.caption, { color: t.c.ink2, fontFamily: t.type.code.fontFamily }]} testID="license-sheet-text">{text}</Text>
              : <Text style={[t.type.caption, { color: t.c.muted }]} testID="license-sheet-text">這個套件沒有附上授權全文檔案，授權依套件宣告為 {open.license}；詳見 https://www.npmjs.com/package/{open.name}</Text>}
          </View>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}
