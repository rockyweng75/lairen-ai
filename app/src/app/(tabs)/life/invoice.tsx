import { checkPeriod, claimWindow, drawDateOf, periodLabel, PRIZES, todayTaipei, type InvoiceWin } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, Button, Card, EmptyState, Notice, Section, SegmentedControl, useToast, ModuleHeader } from '../../../components';
import { useLife } from '../../../features/useLife';
import { localInvoices, setClaimed } from '../../../data/life';
import { isModuleOn } from '../../../data/modules';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { SourceCredit } from '../../../features/SourceCredit';
import { useTheme } from '../../../theme';

const fmtNo = (n: string) => `${n.slice(0, 2)}-${n.slice(2)}`;
const ntd = (n: number) => `$${n.toLocaleString('en-US')}`;

/**
 * 發票對獎（#49）：只下載中獎號碼，和手機上的發票比對（發票不上傳）。全家共用的發票只顯示有中獎與金額；
 * 個人帳的發票只在本人裝置對獎。「標記已領獎」按確認後，共用發票的獎金記一筆家計簿收入（個人帳的只標記，不記到共用帳）。
 */
export default function LifeInvoice() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { sync, me, mutate } = useSession();
  const life = useLife();
  const today = todayTaipei();
  const [period, setPeriod] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<InvoiceWin[] | null>(null);
  const draw = life.draws.find((d) => d.period === period) ?? life.draws[0] ?? null;
  const result = useMemo(() => (draw ? checkPeriod(draw, localInvoices(sync, me?.id ?? null)) : null), [draw, sync, me]);
  const open = result?.wins.filter((w) => !life.claimed[w.id]) ?? [];
  const ledgerOn = isModuleOn(sync, 'ledger');

  const claim = async (wins: InvoiceWin[]) => {
    const shared = wins.filter((w) => !w.personal);
    const amount = shared.reduce((n, w) => n + w.amount, 0);
    let entryId: string | null = 'claimed';
    if (ledgerOn && amount > 0) {
      const m = mutations.addEntry({ type: 'Income', amount, date: today, category: 'otherInc', paymentMethod: 'Cash', note: `統一發票中獎（${periodLabel(draw!.period)}，${shared.length} 張）`, source: 'Manual', sourceRefId: null }, null);
      if (typeof m === 'string') { toast.show({ message: m }); return; }
      mutate(m);
      entryId = m.ids!.id;
    }
    await setClaimed(wins.map((w) => w.id), entryId);
    setConfirm(null);
    toast.show({
      message: ledgerOn && amount > 0 ? `已領獎，家計簿記一筆收入 ${ntd(amount)}` : '已標記領獎',
      onUndo: async () => { await setClaimed(wins.map((w) => w.id), null); if (entryId && entryId !== 'claimed') mutate(mutations.deleteEntry(entryId)); },
    });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.c.lifeBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[4] }}><ModuleHeader title="生活資訊" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 80, gap: t.space[3] }} testID="life-invoice">
        {!draw || !result ? <EmptyState icon="receipt" text="還沒有中獎號碼。單數月 25 日下午開獎後第一次開 App 會自動取得。" /> : (
          <>
            {life.draws.length > 1 ? <SegmentedControl value={draw.period} options={life.draws.map((d) => ({ value: d.period, label: periodLabel(d.period).replace(' 年 ', '/') }))} onChange={setPeriod} testID="invoice-period" /> : null}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <Card style={{ flex: 1, gap: 2 }}><Text style={[t.type.caption, { color: t.c.muted }]}>對了</Text><Text style={[t.type.sheetTitle, { color: t.c.ink }]} testID="invoice-checked">{result.checked} 張</Text></Card>
              <Card style={{ flex: 1, gap: 2 }}><Text style={[t.type.caption, { color: t.c.muted }]}>中獎</Text><Text style={[t.type.sheetTitle, { color: result.total ? t.c.inventory : t.c.ink }]} testID="invoice-total">{ntd(result.total)}</Text></Card>
            </View>
            <Section title={result.wins.length ? `中獎發票・${result.wins.length} 張` : '中獎發票'} icon="receipt" right={<Text style={[t.type.caption, { color: t.c.muted }]}>領獎 {claimWindow(draw.period).from.slice(5).replace('-', '/')}–{claimWindow(draw.period).to.replace(/-/g, '/')}</Text>}>
              {result.wins.length ? result.wins.map((w) => (
                <Pressable key={w.id} accessibilityRole="button" onPress={() => w.purchaseId && router.push(`/purchase/${w.purchaseId}` as never)} testID={`win-${w.number}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: t.space[2] }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[t.type.code, { color: t.c.ink }]}>{fmtNo(w.number)}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]}>{w.date.slice(5).replace('-', '/')} {w.store ?? ''}・{PRIZES[w.prize].label}{w.personal ? '・個人帳' : ''}{life.claimed[w.id] ? '・已領獎' : ''}</Text>
                  </View>
                  <Text style={[t.type.bodyStrong, { color: t.c.inventory }]}>{ntd(w.amount)}</Text>
                </Pressable>
              )) : <Text style={[t.type.body, { color: t.c.ink2 }]} testID="invoice-none">{result.checked ? `這期 ${result.checked} 張都沒中` : '這期還沒有登錄的發票'}</Text>}
              {open.length ? <Button label="標記已領獎・記一筆收入" block onPress={() => setConfirm(open)} testID="invoice-claim" /> : null}
            </Section>
            <Section title="中獎號碼" icon="info" right={<Text style={[t.type.caption, { color: t.c.muted }]}>財政部 {drawDateOf(draw.period).slice(5).replace('-', '/')} 公布</Text>}>
              {draw.special ? <Row label="特別獎 1,000 萬" value={draw.special} /> : null}
              {draw.grand ? <Row label="特獎 200 萬" value={draw.grand} /> : null}
              <Row label="頭獎 20 萬" value={draw.first.join('・')} />
              {draw.extraSixth.length ? <Row label="增開六獎 200" value={draw.extraSixth.join('・')} /> : null}
              <Text style={[t.type.caption, { color: t.c.muted }]}>二～六獎依頭獎末 7～3 碼。</Text>
            </Section>
          </>
        )}
        <SourceCredit ids={['invoice']} testID="invoice-source" />
        <Text style={[t.type.micro, { color: t.c.muted }]}>只下載中獎號碼，你的發票不上傳；個人帳的發票只在本人手機對獎。</Text>
      </ScrollView>
      <BottomSheet visible={!!confirm} onClose={() => setConfirm(null)} title="標記已領獎" testID="invoice-claim-sheet"
        footer={<Button label="確認領獎" block onPress={() => void claim(confirm!)} testID="invoice-claim-confirm" />}>
        {confirm ? (
          <>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>{confirm.length} 張，共 {ntd(confirm.reduce((n, w) => n + w.amount, 0))}</Text>
            {ledgerOn && confirm.some((w) => !w.personal) ? <Text style={[t.type.caption, { color: t.c.muted }]}>共用發票的獎金會在家計簿記一筆「其他收入」{ntd(confirm.filter((w) => !w.personal).reduce((n, w) => n + w.amount, 0))}（日期今天、現金，之後可改）。</Text> : null}
            {confirm.some((w) => w.personal) ? <Notice text="個人帳的發票只標記已領獎，不記到共用帳。" tone="info" /> : null}
          </>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[3], paddingVertical: 2 }}>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{label}</Text>
      <Text style={[t.type.code, { color: t.c.ink, flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}
