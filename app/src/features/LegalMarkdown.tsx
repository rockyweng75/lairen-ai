import { Fragment, type ReactNode } from 'react';
import { Linking, Text, View, type TextInstance } from 'react-native';
import { useTheme } from '../theme';
import { stripHtmlComments } from '@home/shared';

/**
 * 法律文件用的簡易 Markdown（#90）：標題（# ## ###）、條列（-）、引言（>）、表格、段落；
 * 行內只處理 **粗體**、`程式碼`、<網址>、[文字](連結)。HTML 註解（擁有者待辦）不顯示。
 * 英文段落的換行合併成空格，中文直接接起來。
 */
export type MdBlock =
  | { type: 'h'; level: 1 | 2 | 3; text: string }
  | { type: 'p'; text: string }
  | { type: 'li'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'table'; head: string[]; rows: string[][] };

const joinLine = (a: string, b: string) => (!a ? b : /[\x21-\x7e]$/.test(a) && /^[\x21-\x7e]/.test(b) ? `${a} ${b}` : `${a}${b}`);
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function parseMarkdown(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  const lines = stripHtmlComments(src).replace(/\r\n/g, '\n').split('\n');
  let para: string | null = null;
  const flush = () => { if (para) out.push({ type: 'p', text: para }); para = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const s = line.trim();
    if (!s) { flush(); continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(s);
    if (h) { flush(); out.push({ type: 'h', level: h[1].length as 1 | 2 | 3, text: h[2] }); continue; }
    if (/^[-*]\s+/.test(s)) { flush(); out.push({ type: 'li', text: s.replace(/^[-*]\s+/, '') }); continue; }
    if (s.startsWith('>')) {
      flush();
      const text = s.replace(/^>\s?/, '');
      const prev = out[out.length - 1];
      if (prev?.type === 'quote' && i > 0 && lines[i - 1].trim().startsWith('>')) prev.text = joinLine(prev.text, text);
      else out.push({ type: 'quote', text });
      continue;
    }
    if (s.startsWith('|') && /^\|?\s*:?-{3,}/.test((lines[i + 1] ?? '').trim())) {
      flush();
      const head = cells(s);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i++; }
      i--;
      out.push({ type: 'table', head, rows });
      continue;
    }
    // 條列的續行（縮排）接在上一個項目
    const prev = out[out.length - 1];
    if (para === null && prev?.type === 'li' && /^\s{2,}/.test(line)) { prev.text = joinLine(prev.text, s); continue; }
    para = para === null ? s : joinLine(para, s);
  }
  flush();
  return out;
}

/** 行內格式 */
function Inline({ text, color }: { text: string; color: string }) {
  const t = useTheme();
  const parts: ReactNode[] = [];
  const re = /(\*{2,3})(.+?)\1|`([^`]+)`|<(https?:\/\/[^>\s]+)>|\[([^\]]+)\]\(([^)]+)\)|(https?:\/\/[^\s）)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[2]) parts.push(<Text key={k++} style={{ fontWeight: t.type.bodyStrong.fontWeight }}>{m[2]}</Text>);
    else if (m[3]) parts.push(<Text key={k++} style={{ fontFamily: t.type.code.fontFamily }}>{m[3]}</Text>);
    else {
      const url = m[4] ?? m[7] ?? (m[6]?.startsWith('http') ? m[6] : null);
      const label = m[4] ?? m[5] ?? m[7];
      parts.push(url
        ? <Text key={k++} accessibilityRole="link" style={{ color: t.accent, textDecorationLine: 'underline' }} onPress={() => void Linking.openURL(url).catch(() => 0)}>{label}</Text>
        : <Fragment key={k++}>{label}</Fragment>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <Text style={{ color }}>{parts}</Text>;
}

/** sections：二級標題（章節）的元件，給目錄量位置、捲動用 */
export function LegalMarkdown({ source, testID, sections }: { source: string; testID?: string; sections?: Record<string, TextInstance | null> }) {
  const t = useTheme();
  const blocks = parseMarkdown(source);
  return (
    <View style={{ gap: t.space[2] }} testID={testID}>
      {blocks.map((b, i) => {
        if (b.type === 'h') {
          const style = b.level === 1 ? t.type.title : b.level === 2 ? t.type.sheetTitle : t.type.bodyStrong;
          return <Text key={i} accessibilityRole="header" ref={b.level === 2 && sections ? (r) => { sections[b.text] = r; } : undefined} style={[style, { color: t.c.ink, marginTop: i ? t.space[3] : 0 }]}><Inline text={b.text} color={t.c.ink} /></Text>;
        }
        if (b.type === 'li') {
          return (
            <View key={i} style={{ flexDirection: 'row', gap: t.space[2], paddingLeft: t.space[1] }}>
              <Text style={[t.type.body, { color: t.c.muted }]}>•</Text>
              <Text style={[t.type.body, { flex: 1 }]}><Inline text={b.text} color={t.c.ink2} /></Text>
            </View>
          );
        }
        if (b.type === 'quote') {
          return (
            <View key={i} style={{ borderLeftWidth: 3, borderLeftColor: t.accent, backgroundColor: t.accentTint, borderRadius: t.radius.md, padding: t.space[3] }}>
              <Text style={t.type.body}><Inline text={b.text} color={t.c.ink} /></Text>
            </View>
          );
        }
        if (b.type === 'table') {
          return (
            <View key={i} style={{ gap: t.space[2] }}>
              {b.rows.map((r, j) => (
                <View key={j} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, padding: t.space[3], gap: t.space[1] }}>
                  <Text style={t.type.bodyStrong}><Inline text={r[0] ?? ''} color={t.c.ink} /></Text>
                  {r.slice(1).map((c, n) => (
                    <Text key={n} style={t.type.caption}><Inline text={`${b.head[n + 1] ?? ''}：${c}`} color={t.c.ink2} /></Text>
                  ))}
                </View>
              ))}
            </View>
          );
        }
        return <Text key={i} style={t.type.body}><Inline text={b.text} color={t.c.ink2} /></Text>;
      })}
    </View>
  );
}
