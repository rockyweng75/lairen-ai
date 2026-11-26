import type { ReportSection } from '@home/shared';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Platform, Pressable, Share, Switch, Text, View } from 'react-native';
import { BackHeader, Button, Card, ConfirmDialog, FormField, Notice, Screen, Section, useToast } from '../../components';
import { clearDiag, diagEntries, subscribeDiag } from '../../data/diagLog';
import { buildSections, feedbackUrl, finalText, finalTitle, quota, screenshotFrom, submitFeedback } from '../../data/feedback';
import { pickPhoto } from '../../data/pickPhoto';
import { lastScreen } from '../../features/DiagTracker';
import { useTheme } from '../../theme';
import { fontFamily } from '../../theme/tokens';

/** 收合時每段日誌只顯示最後幾筆 */
const COLLAPSED_LINES = 5;

const canShare = () => Platform.OS !== 'web' || typeof (globalThis.navigator as { share?: unknown } | undefined)?.share === 'function';

/**
 * 回報問題（#86）：填寫 → 預覽（實際要送的文字，每段可刪、日誌可展開全文）→ 送出到開發者／分享／複製。
 * 日誌寫入時已模糊化，組裝時再模糊化一次；名稱換成代號（物品#3），對照表只在這台裝置。
 */
export default function Feedback() {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const appsScript = feedbackUrl();
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState('');
  const [includeLogs, setIncludeLogs] = useState(true);
  const [shot, setShot] = useState<{ mime: 'image/jpeg'; data: string; preview: string } | null>(null);
  const [step, setStep] = useState<'form' | 'preview'>('form');
  const [sections, setSections] = useState<ReportSection[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showFull, setShowFull] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [logCount, setLogCount] = useState(diagEntries().length);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => subscribeDiag(() => setLogCount(diagEntries().length)), []);
  useEffect(() => { if (appsScript) void quota().then((q) => setLeft(q.remaining)); }, [appsScript]);

  const text = useMemo(() => (step === 'preview' ? finalText(sections, removed) : ''), [step, sections, removed]);
  const title = useMemo(() => finalTitle(description), [description]);
  const descriptionGone = removed.has('description');

  const toPreview = () => {
    if (!description.trim()) { setError('請描述發生什麼事'); return; }
    setError(null);
    setSections(buildSections({ description, steps, includeLogs, screen: lastScreen() }));
    setRemoved(new Set());
    setExpanded(new Set());
    setShowFull(false);
    setStep('preview');
  };

  const removeSection = (s: ReportSection) => {
    setRemoved((r) => new Set(r).add(s.id));
    toast.show({ message: `已刪除「${s.title}」`, onUndo: () => setRemoved((r) => { const n = new Set(r); n.delete(s.id); return n; }) });
  };

  const copy = async () => {
    await Clipboard.setStringAsync(`${title}\n\n${text}`);
    toast.show({ message: '已複製回報內容，可以貼到 Email 或 LINE' });
  };
  const share = async () => {
    try {
      await Share.share({ title, message: `${title}\n\n${text}` });
    } catch {
      await copy();
    }
  };
  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await submitFeedback({ title, body: text, screenshot: shot ? { mime: shot.mime, data: shot.data } : undefined });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    toast.show({ message: `已送出回報 #${r.issue}`, action: { label: '我的回報', onPress: () => router.push('/feedback/mine' as never) } });
    router.replace('/feedback/mine' as never);
  };

  const attach = async () => {
    const p = await pickPhoto('library');
    if (!p) return;
    const s = await screenshotFrom(p.uri).catch(() => null);
    if (!s) { setError('截圖太大或讀取失敗，請換一張'); return; }
    setShot(s);
  };

  if (step === 'preview') {
    return (
      <Screen
        footer={
          <>
            {error ? <Notice text={error} testID="feedback-error" /> : null}
            {appsScript ? <Button label={busy ? '送出中' : '送出給開發者'} icon="send" block loading={busy} disabled={descriptionGone || busy || left === 0} onPress={() => void send()} testID="feedback-send" /> : null}
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              {canShare() ? <Button label="分享" icon="open" variant={appsScript ? 'outline' : 'primary'} size="md" disabled={descriptionGone} onPress={() => void share()} style={{ flex: 1 }} testID="feedback-share" /> : null}
              <Button label="複製" icon="document" variant={appsScript || canShare() ? 'outline' : 'primary'} size="md" disabled={descriptionGone} onPress={() => void copy()} style={{ flex: 1 }} testID="feedback-copy" />
            </View>
          </>
        }
      >
        <BackHeader title="預覽回報" />
        <Text style={[t.type.body, { color: t.c.ink2 }]}>這就是實際要送出的內容。名稱已換成代號（例：物品#3），金鑰、權杖、金額、網址路徑都已遮蔽；不想給的段落可以刪掉。</Text>
        {descriptionGone ? <Notice text="「發生什麼事」是必填，請按提示列的「復原」" testID="feedback-need-description" /> : null}
        {sections.filter((s) => !removed.has(s.id)).map((s) => {
          const lines = s.lines;
          const open = expanded.has(s.id);
          const shown = lines && !open && lines.length > COLLAPSED_LINES ? lines.slice(-COLLAPSED_LINES) : null;
          return (
            <Card key={s.id} testID={`feedback-section-${s.id}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{s.title}</Text>
                <Button label="刪除" icon="delete" variant="danger-outline" size="sm" onPress={() => removeSection(s)} testID={`feedback-remove-${s.id}`} />
              </View>
              <Text selectable style={[t.type.caption, { color: t.c.ink2, fontFamily: lines ? fontFamily.mono : undefined }]} testID={`feedback-body-${s.id}`}>
                {shown ? `…前面還有 ${lines!.length - COLLAPSED_LINES} 筆\n${shown.join('\n')}` : lines ? lines.join('\n') : s.body}
              </Text>
              {lines && lines.length > COLLAPSED_LINES ? (
                <Pressable onPress={() => setExpanded((x) => { const n = new Set(x); if (open) n.delete(s.id); else n.add(s.id); return n; })} accessibilityRole="button" testID={`feedback-expand-${s.id}`}>
                  <Text style={[t.type.control, { color: t.accent }]}>{open ? '收合' : `展開全部 ${lines.length} 筆`}</Text>
                </Pressable>
              ) : null}
            </Card>
          );
        })}
        {shot ? (
          <Card testID="feedback-shot-preview">
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>截圖（只送給開發者，不公開）</Text>
            <Image source={{ uri: shot.preview }} style={{ width: '100%', aspectRatio: 0.6, borderRadius: t.radius.md }} resizeMode="contain" />
            <Button label="移除截圖" variant="danger-outline" size="sm" onPress={() => setShot(null)} testID="feedback-shot-remove" />
          </Card>
        ) : null}
        <Pressable onPress={() => setShowFull((v) => !v)} accessibilityRole="button" testID="feedback-full-toggle">
          <Text style={[t.type.control, { color: t.accent }]}>{showFull ? '收合全文' : '顯示要送出的全文'}</Text>
        </Pressable>
        {showFull ? <Text selectable style={[t.type.caption, { color: t.c.ink2, fontFamily: fontFamily.mono }]} testID="feedback-full-text">{`${title}\n\n${text}`}</Text> : null}
        {appsScript ? (
          <Text style={[t.type.caption, { color: t.c.muted }]}>
            {`「送出給開發者」會在 GitHub 開一個公開的問題回報（截圖另存、只有開發者看得到）。每台裝置 24 小時最多 5 次${left !== null ? `，還可以送 ${left} 次` : ''}。`}
          </Text>
        ) : null}
        <Text style={[t.type.caption, { color: t.c.muted }]}>{appsScript ? '也可以用分享或複製寄給開發者。' : '用分享或複製把這段文字寄給開發者（Email、LINE 都可以）；截圖請自己另外附上。'}</Text>
        <Button label="回去修改" variant="outline" size="md" onPress={() => setStep('form')} testID="feedback-back" />
      </Screen>
    );
  }

  return (
    <Screen footer={<Button label="預覽" block onPress={toPreview} testID="feedback-preview" />}>
      <BackHeader title="回報問題" actions={[{ icon: 'history', label: '我的回報', onPress: () => router.push('/feedback/mine' as never) }]} />
      {from === 'error' ? <Notice tone="info" text="剛才發生錯誤，錯誤紀錄已附在日誌裡。說明一下你在做什麼，會更容易找到原因。" testID="feedback-from-error" /> : null}
      {error ? <Notice text={error} testID="feedback-error" /> : null}
      <FormField label="發生什麼事（必填）" value={description} onChangeText={setDescription} multiline placeholder="例：在物品頁按「用掉 1 個」後畫面卡住" style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: t.space[2] }} testID="feedback-description" />
      <FormField label="怎麼重現（選填）" value={steps} onChangeText={setSteps} multiline placeholder="1. 打開… 2. 按…" style={{ minHeight: 72, textAlignVertical: 'top', paddingTop: t.space[2] }} testID="feedback-steps" />
      <Section title="自動附上">
        <Text style={[t.type.caption, { color: t.c.muted }]}>App 版本、系統版本、機型與目前畫面（路徑不含資料 id）。</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <View style={{ flex: 1, gap: t.space[1] }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>附上日誌</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="feedback-log-count">{`最近 2 天、${logCount} 筆：錯誤、畫面切換、同步、外部資料、App 狀態。已模糊化，送出前可以再看一次。`}</Text>
          </View>
          <Switch value={includeLogs} onValueChange={setIncludeLogs} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="附上日誌" testID="feedback-include-logs" />
        </View>
        {logCount ? <Button label="清除日誌" variant="danger-outline" size="sm" onPress={() => setConfirmClear(true)} style={{ alignSelf: 'flex-start' }} testID="feedback-clear-logs" /> : null}
      </Section>
      {appsScript ? (
        <Section title="截圖（選填）">
          <Text style={[t.type.caption, { color: t.c.muted }]}>截圖可能有個人資料：只存在開發者的雲端硬碟、不公開，送出前會讓你看一次。</Text>
          {shot ? <Image source={{ uri: shot.preview }} style={{ width: 96, height: 160, borderRadius: t.radius.md }} resizeMode="cover" /> : null}
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <Button label={shot ? '換一張' : '選擇截圖'} icon="photo" variant="outline" size="sm" onPress={() => void attach()} testID="feedback-shot" />
            {shot ? <Button label="移除" variant="danger-outline" size="sm" onPress={() => setShot(null)} /> : null}
          </View>
        </Section>
      ) : null}
      <ConfirmDialog
        visible={confirmClear}
        title="清除日誌？"
        message="這台裝置上最近 2 天的診斷日誌會全部刪除，之後回報就看不到之前發生的事。"
        confirmLabel="清除"
        onConfirm={() => { setConfirmClear(false); void clearDiag().then(() => toast.show({ message: '已清除日誌' })); }}
        onCancel={() => setConfirmClear(false)}
      />
    </Screen>
  );
}
