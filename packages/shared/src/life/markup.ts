/**
 * 從 HTML／XML 取標籤區塊，用 indexOf 逐段往後找（線性時間）。
 * 取代 /<tr[\s\S]*?<\/tr>/ 這類寫法：遇到大量沒有結尾的開頭標籤時會變成平方時間（CodeQL js/polynomial-redos），
 * 而停班停課、發票、油價都是從網路抓來的內容。
 */

/** 只把 ASCII 大寫轉小寫，字串長度不變（toLowerCase 遇到少數字元會改變長度，索引會錯位） */
const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const isTagEnd = (c: string | undefined) => c === undefined || c === '>' || c === '/' || c === ' ' || c === '\t' || c === '\n' || c === '\r';

/** 取出所有 <tag …>…</tag> 區塊（含標籤本身）；tags 可給多個（如 td、th，結尾可互相配對）；預設不分大小寫 */
export function tagBlocks(src: string, tags: string[], ignoreCase = true): string[] {
  const hay = ignoreCase ? asciiLower(src) : src;
  const names = ignoreCase ? tags.map(asciiLower) : tags;
  const out: string[] = [];
  let i = 0;
  while (i < hay.length) {
    let start = -1;
    for (const t of names) {
      let p = hay.indexOf(`<${t}`, i);
      while (p >= 0 && !isTagEnd(hay[p + t.length + 1])) p = hay.indexOf(`<${t}`, p + 1);
      if (p >= 0 && (start < 0 || p < start)) start = p;
    }
    if (start < 0) break;
    let end = -1, endLen = 0;
    for (const t of names) {
      const q = hay.indexOf(`</${t}>`, start);
      if (q >= 0 && (end < 0 || q < end)) { end = q; endLen = t.length + 3; }
    }
    if (end < 0) break;
    out.push(src.slice(start, end + endLen));
    i = end + endLen;
  }
  return out;
}

/** 區塊去掉最外層開頭與結尾標籤，只留內容 */
export function tagInner(block: string): string {
  const a = block.indexOf('>'), b = block.lastIndexOf('</');
  return a >= 0 && b > a ? block.slice(a + 1, b) : '';
}

/** 第一個 <tag>…</tag> 的內容；沒有就 undefined */
export function tagText(src: string, tag: string, ignoreCase = false): string | undefined {
  const b = tagBlocks(src, [tag], ignoreCase)[0];
  return b === undefined ? undefined : tagInner(b);
}

/** 移除 HTML 註解 <!-- … -->（用 indexOf，不會因移除後拼出新的註解開頭而漏掉；沒結尾的註解連同後面全部移除） */
export function stripHtmlComments(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const a = src.indexOf('<!--', i);
    if (a < 0) { out += src.slice(i); break; }
    out += src.slice(i, a);
    const b = src.indexOf('-->', a + 4);
    if (b < 0) break;
    i = b + 3;
  }
  return out.includes('<!--') ? stripHtmlComments(out) : out;
}

/** 去掉 HTML 標籤只留文字：標籤換成 sep，殘留的 < > 一併移除（避免拼出新標籤） */
export function stripTags(src: string, sep = ''): string {
  // 逐字掃描：< 到 > 之間整段換成 sep；任何 < > 本身都不會留在結果裡
  let out = '';
  let start = -1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '<') {
      if (start >= 0) out += src.slice(start + 1, i); // 前一個 < 沒有結尾：保留它後面的文字
      start = i;
    } else if (c === '>') {
      if (start >= 0) { out += sep; start = -1; }
    } else if (start < 0) out += c;
  }
  if (start >= 0) out += src.slice(start + 1);
  return out;
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
/** 一次解碼常見 HTML 實體（單趟，不會把 &amp;lt; 解成 <） */
export function decodeEntities(src: string): string {
  return src.replace(/&(lt|gt|amp|quot|apos|nbsp|#39);/g, (_, k: string) => ENTITIES[k]);
}
