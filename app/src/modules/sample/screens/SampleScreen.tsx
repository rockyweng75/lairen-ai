import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, Button, EmptyState, Fab, fabClearance, FormField, ModuleHeader, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { ThemeProvider, useTheme } from '../../../theme';
import { sampleNotes } from '../data';

/** 範例模組：清單＋新增面板（BottomSheet）＋左滑刪除（可復原） */
export default function SampleScreen() {
  return (
    <ThemeProvider module="inventory">
      <SampleList />
    </ThemeProvider>
  );
}

function SampleList() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const notes = useMemo(() => sampleNotes(sync), [sync]);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  const save = () => {
    const m = mutations.addSampleNote(draft ?? '');
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: `已新增「${(draft ?? '').trim()}」`, onUndo: async () => mutate(mutations.deleteSampleNote(m.ids!.id)) });
    setDraft(null);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.bg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><ModuleHeader title="範例模組" testID="sample-header" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: fabClearance(t), gap: t.space[3] }} testID="sample-list">
        {!notes.length ? <EmptyState icon="tip" text="還沒有筆記。按右下 ＋ 新增。" /> : null}
        <SwipeGroup>
          {notes.map((n) => (
            <SwipeRow
              key={n.id}
              id={n.id}
              testID={`sample-${n.text}`}
              actions={[{ label: '刪除', icon: 'delete', onPress: () => {
                mutate(mutations.deleteSampleNote(n.id));
                toast.show({ message: `已刪除「${n.text}」`, onUndo: async () => mutate(mutations.restoreSampleNote(n.id)) });
              } }]}
            >
              <Text style={[t.type.body, { color: t.c.ink }]}>{n.text}</Text>
            </SwipeRow>
          ))}
        </SwipeGroup>
      </ScrollView>
      <Fab label="新增筆記" onPress={() => { setError(undefined); setDraft(''); }} testID="sample-add" />
      <BottomSheet visible={draft !== null} onClose={() => setDraft(null)} title="新增筆記" testID="sample-sheet" footer={<Button label="儲存" onPress={save} block testID="sample-save" />}>
        <FormField label="內容" value={draft ?? ''} onChangeText={setDraft} placeholder="例：週末整理陽台" error={error} testID="sample-text" />
      </BottomSheet>
    </SafeAreaView>
  );
}
