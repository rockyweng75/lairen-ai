import { highlightReadable, READ_FONT } from '@home/shared';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { pickPhoto } from '../data/pickPhoto';
import { hasChineseVoice, openTtsSettings, readAloudSupported, readPhoto, speakParas, stopSpeaking, type ReadResult } from '../data/readAloud';
import { useTheme } from '../theme';
import { BigButton } from './BigButton';

/** 辨識結果：大字原文（數字、時間、用量加底色）、念出來、念慢一點、字再大一點、再拍一張 */
export function ReadAloudResult({ paras, onRetake, retakeLabel = '再拍一張' }: { paras: string[]; onRetake?: () => void; retakeLabel?: string }) {
  const t = useTheme();
  const [size, setSize] = useState<number>(READ_FONT.base);
  const [noVoice, setNoVoice] = useState(false);
  useEffect(() => {
    speakParas(paras);
    void hasChineseVoice().then((v) => setNoVoice(v === false));
    return stopSpeaking;
  }, [paras]);
  return (
    <View style={{ gap: t.space[3] }} testID="read-aloud-result">
      {noVoice ? (
        <View style={{ backgroundColor: t.c.cautionTint, borderRadius: t.radius.md, padding: t.space[3], gap: t.space[1] }} testID="read-aloud-no-voice">
          <Text style={[t.type.bodyStrong, { color: t.c.cautionStrong }]}>這支手機還沒有中文語音，所以念不出來。</Text>
          <Text style={[t.type.body, { color: t.c.ink }]}>按下面的按鈕，到「文字轉語音」下載中文（台灣）語音，再回來按「再念一次」。</Text>
          <BigButton label="下載中文語音" tone="secondary" onPress={() => void openTtsSettings()} testID="read-aloud-tts" />
        </View>
      ) : null}
      <View style={{ gap: t.space[3] }}>
        {paras.map((p, i) => (
          <Text key={i} style={{ fontSize: size, lineHeight: Math.round(size * 1.5), color: t.c.ink }} testID="read-aloud-para">
            {highlightReadable(p).map((x, j) => (x.mark ? <Text key={j} style={{ backgroundColor: t.c.cautionTint, color: t.c.cautionStrong, fontWeight: '700' }}>{x.text}</Text> : x.text))}
          </Text>
        ))}
      </View>
      <BigButton label="再念一次" onPress={() => speakParas(paras)} testID="read-aloud-again" />
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><BigButton label="念慢一點" tone="secondary" onPress={() => speakParas(paras, true)} testID="read-aloud-slow" /></View>
        <View style={{ flex: 1 }}><BigButton label="字再大一點" tone="secondary" disabled={size >= READ_FONT.max} onPress={() => setSize((s) => Math.min(READ_FONT.max, s + READ_FONT.step))} testID="read-aloud-bigger" /></View>
      </View>
      {onRetake ? <BigButton label={retakeLabel} tone="secondary" onPress={() => { stopSpeaking(); onRetake(); }} testID="read-aloud-retake" /> : null}
    </View>
  );
}

export const READ_UNCLEAR = '拍得不清楚，靠近一點、光線亮一點再拍一次。';

/**
 * ＃291 念給我聽卡（助手回覆）：拍一張或從相簿選 → 手機上辨識 → 大字＋念出來。
 * 照片辨識完就刪除；辨識出的文字只在畫面上，不存進對話、不送出。
 */
export function ReadAloudCard() {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReadResult | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  if (!readAloudSupported()) {
    return (
      <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4] }} testID="read-aloud-unsupported">
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>這台裝置不支援念給我聽</Text>
        <Text style={[t.type.body, { color: t.c.muted }]}>只有 Android 版 App 可以辨識照片上的字。</Text>
      </View>
    );
  }

  const take = async (source: 'camera' | 'library') => {
    const photo = await pickPhoto(source);
    if (!photo) return;
    setBusy(true);
    setResult(null);
    const r = await readPhoto(photo.uri);
    if (!alive.current) return;
    setResult(r);
    setBusy(false);
  };
  const reset = () => setResult(null);

  return (
    <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[2] }} testID="read-aloud">
      {busy ? <Text style={[t.type.title, { color: t.c.ink }]} testID="read-aloud-busy">正在看上面寫什麼…</Text> : null}
      {result?.ok ? <ReadAloudResult paras={result.paras} onRetake={() => { reset(); void take('camera'); }} /> : null}
      {result && !result.ok ? <Text style={[t.type.title, { color: t.c.ink }]} testID="read-aloud-unclear">{READ_UNCLEAR}</Text> : null}
      {!busy && !result?.ok ? (
        <>
          {!result ? <Text style={[t.type.body, { color: t.c.ink2 }]}>對準藥袋、信件或帳單，整張拍進去。照片只在手機上辨識，看完就刪掉。</Text> : null}
          <BigButton label={result ? '再拍一張' : '拍一張'} onPress={() => void take('camera')} testID="read-aloud-camera" />
          <BigButton label="從相簿選" tone="secondary" onPress={() => void take('library')} testID="read-aloud-library" />
        </>
      ) : null}
    </View>
  );
}
