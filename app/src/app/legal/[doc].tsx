import { useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, Text, View, type ScrollViewInstance, type TextInstance, type ViewInstance } from 'react-native';
import { BackHeader, Button, Card, EmptyState, Screen, Section } from '../../components';
import { Icon } from '../../components/Icon';
import { isLegalDocId, legalDoc } from '../../data/legal';
import { LegalMarkdown } from '../../features/LegalMarkdown';
import { splitLegalBody } from '../../features/legalBody';
import { useTheme } from '../../theme';

/**
 * 法律文件全文（#90）：服務條款、隱私權政策、程式授權（中文說明＋英文全文，以英文版為準）。
 * 首次開啟的使用聲明也連到這裡（還沒同意時允許停留）。
 * 條款與隱私權政策：頁首顯示版本，最新一次更新放在最上面（過去的更新收合），目錄點了跳到章節。
 */
export default function LegalDocScreen() {
  const t = useTheme();
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  if (!isLegalDocId(doc)) {
    return (
      <Screen>
        <BackHeader title="文件" />
        <EmptyState text="找不到這份文件" />
      </Screen>
    );
  }
  const d = legalDoc(doc);
  if (!('original' in d)) return <PolicyScreen doc={doc} title={d.title} body={d.body} version={d.version} effective={d.effective} />;
  return (
    <Screen>
      <BackHeader title={d.title} />
      <View testID={`legal-doc-${doc}`} style={{ gap: t.space[3] }}>
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="legal-license-name">PolyForm Noncommercial License 1.0.0</Text>
        <LegalMarkdown source={d.body} testID="legal-doc-body" />
        <Section title="Required Notice">
          <Text selectable style={[t.type.caption, { color: t.c.ink2 }]} testID="legal-notice">{d.notice}</Text>
        </Section>
        <Section title="授權全文（英文，以此為準）">
          <LegalMarkdown source={d.original} testID="legal-license-original" />
        </Section>
      </View>
    </Screen>
  );
}

/** 服務條款、隱私權政策 */
function PolicyScreen({ doc, title, body, version, effective }: { doc: string; title: string; body: string; version: string; effective: string }) {
  const t = useTheme();
  const { body: text, updates, toc } = useMemo(() => splitLegalBody(body), [body]);
  const [older, setOlder] = useState(false);
  const scroll = useRef<ScrollViewInstance | null>(null);
  // 點目錄時才量章節位置（展開更新紀錄後位置會變）：文件區塊在捲動內容的位置＋標題在文件區塊內的位置
  const docRef = useRef<ViewInstance | null>(null);
  const docY = useRef(0);
  const sections = useRef<Record<string, TextInstance | null>>({}).current;
  const jump = (h: string) => {
    const el = sections[h];
    if (!el || !docRef.current) return;
    el.measureLayout(docRef.current, (_x: number, y: number) => {
      scroll.current?.scrollTo({ y: Math.max(0, docY.current + y - t.space[2]), animated: true });
      // 螢幕閱讀器的焦點也移到該章節標題（網頁版沒有這個 API 就略過）
      AccessibilityInfo.sendAccessibilityEvent?.(el, 'focus');
    }, () => 0);
  };
  const [latest, ...past] = updates;
  return (
    <Screen scrollRef={scroll}>
      <BackHeader title={title} />
      <View ref={docRef} testID={`legal-doc-${doc}`} style={{ gap: t.space[4] }} onLayout={(e) => { docY.current = e.nativeEvent.layout.y; }}>
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="legal-doc-version">{`版本 ${version}・${effective} 生效`}</Text>
        {latest ? (
          <View style={{ borderLeftWidth: 3, borderLeftColor: t.accent, backgroundColor: t.accentTint, borderRadius: t.radius.md, padding: t.space[3], gap: t.space[2] }} testID="legal-latest-update">
            <Text style={[t.type.label, { color: t.accent }]}>{`這一版更新（${latest.version}）`}</Text>
            <LegalMarkdown source={latest.text} />
            {past.length ? <Button label={older ? '收起過去的更新' : `看過去的更新（${past.length}）`} variant="secondary" size="sm" onPress={() => setOlder((v) => !v)} testID="legal-older-toggle" /> : null}
            {older ? (
              <View style={{ gap: t.space[2] }} testID="legal-older-updates">
                {past.map((u) => (
                  <View key={u.version} style={{ gap: t.space[1] }}>
                    <Text style={[t.type.label, { color: t.c.ink2 }]}>{u.version}</Text>
                    <LegalMarkdown source={u.text} />
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        {toc.length > 2 ? (
          <Card testID="legal-toc">
            <Text accessibilityRole="header" style={[t.type.label, { color: t.c.ink2 }]}>目錄</Text>
            {toc.map((h, i) => (
              <Pressable key={h} accessibilityRole="link" accessibilityLabel={`跳到${h}`} onPress={() => jump(h)} testID={`legal-toc-${i}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
                <Text style={[t.type.body, { color: t.accent, flex: 1 }]}>{h}</Text>
                <Icon name="chevronDown" size={16} color={t.c.muted} />
              </Pressable>
            ))}
          </Card>
        ) : null}
        <LegalMarkdown source={text} testID="legal-doc-body" sections={sections} />
      </View>
    </Screen>
  );
}
