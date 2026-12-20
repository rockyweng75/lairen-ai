import { CIRCLE_MODE_LABEL, lentLabel, type ListingRow, type LoanRow } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, Button, Chip, FormField, Notice, Section, useToast } from '../../../../components';
import { mutations } from '../../../../data/mutations';
import { useSession } from '../../../../data/session';
import { getRow, liveRows } from '../../../../data/sync';
import { useToday } from '../../../../data/today';
import { useTheme } from '../../../../theme';
import { useCircles } from './useCircles';

/**
 * 物品頁的「親友圈」（#95）：分享到哪些親友圈（只發布名稱、狀態、備註）、借出狀態「借給 王家」。
 * 標記與借出狀態是自家資料（寫進變更紀錄）；沒有加入親友圈的家庭看不到這一段。
 */
export function CircleShareSection({ itemId, itemName }: { itemId: string; itemName: string }) {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const { circles } = useCircles();
  const today = useToday();
  const listing = getRow<ListingRow>(sync, 'circleListing', itemId);
  const lent = liveRows<LoanRow>(sync, 'circleLoan').find((l) => l.itemId === itemId && l.status === 'lent');
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setChosen(listing?.circles ?? circles.map((c) => c.id)); setNote(listing?.note ?? ''); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!circles.length && !listing && !lent) return null;
  const names = (ids: string[]) => ids.map((id) => circles.find((c) => c.id === id)?.name).filter(Boolean).join('、');

  const save = () => {
    const m = mutations.markForCircle(sync, itemId, { mode: 'lend', circles: chosen, note });
    if (typeof m === 'string') { setError(m); return; }
    const prev = listing;
    mutate(m);
    setOpen(false);
    toast.show({ message: `已分享「${itemName}」到親友圈`, onUndo: async () => {
      if (!prev) mutate(mutations.undoCircleListing(itemId));
      else { const r = mutations.markForCircle(sync, itemId, { mode: prev.mode, circles: prev.circles, note: prev.note }); if (typeof r !== 'string') mutate(r); }
    } });
  };
  const stop = () => {
    const m = mutations.unmarkCircle(sync, itemId);
    if (typeof m === 'string') { setError(m); return; }
    mutate(m);
    toast.show({ message: `已停止分享「${itemName}」`, onUndo: async () => mutate(mutations.restoreCircleListing(itemId)) });
  };

  return (
    <Section title="親友圈" testID="item-circle">
      {lent ? <Text style={[t.type.bodyStrong, { color: lentLabel(lent.borrowerNick, lent.dueDate, today).overdue ? t.c.danger : t.c.warning }]} testID="item-lent-to">{lentLabel(lent.borrowerNick, lent.dueDate, today).text}</Text> : null}
      {listing ? <Text style={[t.type.control, { color: t.c.ink2 }]} testID="item-circle-status">{CIRCLE_MODE_LABEL[listing.mode]}・分享到 {names(listing.circles) || '親友圈'}{listing.note ? `・${listing.note}` : ''}</Text>
        : <Text style={[t.type.caption, { color: t.c.muted }]}>分享後，親友圈的家庭只看得到名稱、狀態與備註，不會看到位置與價格。</Text>}
      {error && !open ? <Notice text={error} testID="item-circle-error" /> : null}
      <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
        {circles.length ? <Button label={listing ? '修改分享' : '分享到親友圈'} icon="family" size="sm" variant="outline" onPress={() => setOpen(true)} testID="item-circle-share" /> : null}
        {listing ? <Button label="停止分享" size="sm" variant="danger-outline" onPress={stop} testID="item-circle-stop" /> : null}
        {lent ? <Button label="查看借用" size="sm" variant="outline" onPress={() => router.push(`/circles/${lent.circle}` as never)} testID="item-circle-open" /> : null}
      </View>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={`分享「${itemName}」到親友圈`} testID="item-circle-sheet"
        footer={<Button label="分享" block onPress={save} testID="item-circle-save" />}>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>分享方式</Text>
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
          <Chip role="radio" label="可借" selected onPress={() => {}} testID="item-circle-mode-lend" />
          <Text style={[t.type.caption, { color: t.c.muted, alignSelf: 'center' }]}>可送、徵求、合購之後開放</Text>
        </View>
        <Text style={[t.type.label, { color: t.c.ink2 }]}>分享到</Text>
        <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
          {circles.map((c) => <Chip key={c.id} label={c.name} selected={chosen.includes(c.id)} onPress={() => setChosen((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))} testID={`item-circle-pick-${c.name}`} />)}
        </View>
        <FormField label="備註（可不填）" value={note} onChangeText={setNote} placeholder="例：週末可借、附兩顆電池" testID="item-circle-note" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>只分享名稱、狀態與備註；位置、價格、購買資訊與家計簿都不會分享。</Text>
        {error ? <Notice text={error} testID="item-circle-sheet-error" /> : null}
      </BottomSheet>
    </Section>
  );
}
