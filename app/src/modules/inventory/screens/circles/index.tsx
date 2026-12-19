import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BackHeader, Badge, BottomSheet, Button, Card, EmptyState, FormField, Notice, QrCode, Screen, Section, useToast } from '../../../../components';
import { canPublish, createCircle, joinCircle, loadCircles, saveCircles, removeCircleLocal } from '../../circles';
import { useSession } from '../../../../data/session';
import { SensitiveGate, useSensitiveScreen } from '../../../../features/AppLock';
import { useCircles } from '../../components/circles/useCircles';
import { useTheme } from '../../../../theme';

/**
 * 親友圈（#95）：和親戚、朋友家互相借東西。
 * 每家把標記的物品發布到自己的同步管道（端對端加密），加入時面對面交換邀請碼與回覆碼。
 */
export default function Circles() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { household } = useSession();
  const { circles, cache, env, refresh } = useCircles();
  const [sheet, setSheet] = useState<'create' | 'join' | null>(null);
  const [name, setName] = useState('');
  const [nick, setNick] = useState(household?.name ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ code: string; name: string } | null>(null);
  const publishable = canPublish(env?.sync ?? null);
  // issue 112：回覆碼含親友圈金鑰加密的唯讀權杖 → 敏感畫面（FLAG_SECURE；App 鎖「只在敏感畫面」時先解鎖）
  const sensitive = useSensitiveScreen(!!reply);

  const close = () => { setSheet(null); setError(null); setCode(''); setName(''); };
  const create = async () => {
    if (!env) return;
    setBusy(true);
    setError(null);
    try {
      const st = await createCircle({ name, nick }, env);
      const all = await loadCircles();
      await saveCircles({ circles: [...all.circles, st] });
      close();
      toast.show({ message: `已建立「${st.name}」`, onUndo: async () => { await removeCircleLocal(st.id, st.householdId); } });
      router.push(`/circles/${st.id}` as never);
    } catch (e) {
      setError(e instanceof Error ? e.message : '建立失敗');
    } finally {
      setBusy(false);
    }
  };
  const join = async () => {
    if (!env) return;
    setBusy(true);
    setError(null);
    try {
      const all = await loadCircles();
      const r = await joinCircle(code, nick, env, all.circles);
      await saveCircles({ circles: [...all.circles, r.st] });
      close();
      setReply({ code: r.reply, name: r.st.name });
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : '加入失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <BackHeader title="親友圈" />
      <Text style={[t.type.body, { color: t.c.ink2 }]}>和親戚、朋友家互相借東西。只會分享你標記的物品名稱與狀態，不含位置、價格與家計簿；內容用親友圈金鑰加密，同步伺服器看不到。</Text>
      {!publishable ? <Notice tone="info" text="你家還沒設定同步方式：可以加入與瀏覽，但不能發布物品或申請借用。到「家庭與設定」設定家裡的伺服器或 Google 雲端硬碟。" testID="circles-no-channel" /> : null}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="建立親友圈" icon="add" size="md" block onPress={() => setSheet('create')} testID="circle-create-open" /></View>
        <View style={{ flex: 1 }}><Button label="加入親友圈" icon="qr" size="md" variant="outline" block onPress={() => setSheet('join')} testID="circle-join-open" /></View>
      </View>

      <Section title="我家的親友圈" testID="circles-list">
        {!circles.length ? <EmptyState icon="family" text="還沒有親友圈。建立一個，或請親友出示邀請碼加入。" testID="circles-empty" /> : null}
        {circles.map((c) => {
          const homes = Object.keys(cache[c.id] ?? {}).filter((h) => !c.removed.includes(h)).length;
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push(`/circles/${c.id}` as never)} testID={`circle-${c.name}`}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{c.name}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>我家暱稱：{c.myNick}・{c.members.filter((m) => !c.removed.includes(m.household)).length} 個親友家庭{homes ? `・已讀到 ${homes} 家` : ''}</Text>
                </View>
                {c.createdBy === c.householdId ? <Badge label="建立者" tone="neutral" /> : null}
              </Card>
            </Pressable>
          );
        })}
      </Section>

      <BottomSheet visible={sheet === 'create'} onClose={close} title="建立親友圈" testID="circle-create-sheet"
        footer={<Button label="建立" block loading={busy} onPress={() => void create()} testID="circle-create-save" />}>
        <FormField label="親友圈名稱" value={name} onChangeText={setName} placeholder="例：巷口鄰居、外婆家" testID="circle-name" />
        <FormField label="你家在圈裡的暱稱" value={nick} onChangeText={setNick} placeholder="例：王家" testID="circle-nick" />
        {error ? <Notice text={error} testID="circle-error" /> : null}
      </BottomSheet>

      <BottomSheet visible={sheet === 'join'} onClose={close} title="加入親友圈" testID="circle-join-sheet"
        footer={<Button label="加入" block loading={busy} onPress={() => void join()} testID="circle-join-save" />}>
        <FormField label="親友圈邀請碼" value={code} onChangeText={setCode} placeholder="homeinv1:…" multiline autoCapitalize="none" autoCorrect={false} style={{ minHeight: 88, textAlignVertical: 'top' }} testID="circle-join-code" />
        <FormField label="你家在圈裡的暱稱" value={nick} onChangeText={setNick} placeholder="例：李家" testID="circle-join-nick" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>加入後會產生回覆碼，請給邀請你的人掃描，對方才讀得到你家分享的物品。</Text>
        {error ? <Notice text={error} testID="circle-error" /> : null}
      </BottomSheet>

      <BottomSheet visible={!!reply} onClose={() => setReply(null)} title={`已加入「${reply?.name ?? ''}」`} testID="circle-reply-sheet"
        footer={<Button label="完成" block onPress={() => setReply(null)} testID="circle-reply-done" />}>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>請邀請你的人在親友圈頁按「收下回覆碼」掃描這個 QR Code（或複製文字傳給對方），對方才讀得到你家分享的物品。</Text>
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} label="解鎖以顯示回覆碼" /> : (<>
          {reply ? <QrCode value={reply.code} testID="circle-reply-qr" /> : null}
          <Text selectable numberOfLines={2} style={[t.type.caption, { color: t.c.muted }]} testID="circle-reply-text">{reply?.code}</Text>
        </>)}
      </BottomSheet>
    </Screen>
  );
}
