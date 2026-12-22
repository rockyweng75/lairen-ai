import { describe, expect, it } from 'vitest';
import { applyOp, emptyMaterialized, formatHlc, isUnsafeKey, type Op } from '../src/oplog';
import { trimTrailing } from '../src/trim';
import { shortTrainType } from '../src/life/tdx';

const op = (o: Partial<Op>): Op => ({ id: 'o1', device: 'd1', seq: 1, hlc: formatHlc({ ms: 1000, counter: 0, device: 'd1' }), author: 'mom', entity: 'items', entityId: 'i1', kind: 'create', fields: { name: '牛奶' }, ...o } as Op);

describe('CodeQL 修正', () => {
  it('其他裝置送來的紀錄不能改到物件原型', () => {
    const m = emptyMaterialized();
    applyOp(m, op({ entityId: '__proto__', fields: { polluted: true } }));
    applyOp(m, op({ entity: 'constructor' }));
    applyOp(m, op({ device: '__proto__' }));
    applyOp(m, op({ id: 'o2', fields: { ['__proto__']: { polluted: true }, constructor: 'x', name: '牛奶' } }));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(m.entities)).toEqual(['items']);
    expect(Object.keys(m.entities.items)).toEqual(['i1']);
    expect(m.entities.items.i1.name).toBe('牛奶');
    expect(Object.prototype.hasOwnProperty.call(m.entities.items.i1, 'constructor')).toBe(false);
    expect(isUnsafeKey('prototype')).toBe(true);
    expect(isUnsafeKey('items')).toBe(false);
  });
  it('去掉尾端字元不用正規式，結果一樣', () => {
    expect(trimTrailing('https://a.tw///', '/')).toBe('https://a.tw');
    expect(trimTrailing('abc==', '=')).toBe('abc');
    expect(trimTrailing('abc', '=')).toBe('abc');
    expect(trimTrailing('////', '/')).toBe('');
    const long = '/'.repeat(50000) + 'x';
    expect(trimTrailing(long, '/')).toBe(long);
  });
  it('車種名稱去掉括號', () => {
    expect(shortTrainType('新自強(EMU3000)')).toBe('新自強');
    expect(shortTrainType('(測試)')).toBe('台鐵');
  });
});

import { tagBlocks, tagInner, tagText } from '../src/life/markup';

describe('標籤區塊擷取（取代回溯正規式）', () => {
  it('和原本正規式結果一樣：不分大小寫、td／th 混用、不會把 <track> 當 <tr>', () => {
    const html = '<TABLE><tr class="a"><td>臺北市</td><TH>停班停課</th></tr><track></track><tr><td>新北市</td><td>照常</TD></TR></table>';
    const rows = tagBlocks(html, ['tr']);
    expect(rows).toHaveLength(2);
    expect(tagBlocks(rows[0], ['td', 'th']).map(tagInner)).toEqual(['臺北市', '停班停課']);
    expect(tagBlocks(rows[1], ['td', 'th']).map(tagInner)).toEqual(['新北市', '照常']);
  });
  it('XML 區分大小寫；取第一個標籤內容', () => {
    const xml = '<item><title>115年01-02月</title><description>特別獎 1</description></item><Item><title>x</title></Item>';
    expect(tagBlocks(xml, ['item'], false)).toHaveLength(1);
    expect(tagText(xml, 'title')).toBe('115年01-02月');
    expect(tagText(xml, 'link')).toBeUndefined();
  });
  it('大量沒有結尾的開頭標籤也很快', () => {
    const evil = '<tr'.repeat(200000);
    const t0 = Date.now();
    expect(tagBlocks(evil, ['tr'])).toEqual([]);
    expect(tagBlocks('<td>'.repeat(100000) + '</td>', ['td', 'th'])).toHaveLength(1);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

import { decodeEntities, stripHtmlComments, stripTags } from '../src/life/markup';

describe('去註解、去標籤、實體解碼（CodeQL 不完整清理）', () => {
  it('移除註解後拼出的新註解也會被移除；沒結尾的註解連同後面移除', () => {
    expect(stripHtmlComments('a<!-- x -->b')).toBe('ab');
    expect(stripHtmlComments('a<!<!-- y -->-- z -->c')).toBe('ac');
    expect(stripHtmlComments('ok<!-- 待辦')).toBe('ok');
  });
  it('去標籤後不會殘留可拼成標籤的 < >', () => {
    expect(stripTags('<scr<b>ipt>x', '')).toBe('scriptx');
    expect(stripTags('a<br>b', ' ')).toBe('a b');
  });
  it('實體只解碼一次', () => {
    expect(decodeEntities('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;');
    expect(decodeEntities('A&amp;B&nbsp;C')).toBe('A&B C');
  });
  it('大量重複的開頭也很快', () => {
    const t0 = Date.now();
    stripHtmlComments('<!--'.repeat(50000));
    stripTags('<'.repeat(100000));
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});
