import { describe, expect, it } from 'vitest';
import { cleanLinkText, LINK_EXAMPLES, linkLogLabel, linkScreenHref, linkScreenModule, parseLairenLink } from '../src/deeplink';

const ok = (url: string) => { const r = parseLairenLink(url); if (!r.ok) throw new Error(r.reason); return r.command; };
const reason = (url: string) => { const r = parseLairenLink(url); return r.ok ? null : r.reason; };

describe('#110 連結指令解析', () => {
  it('各指令與參數', () => {
    expect(ok('lairen://ask?text=%E8%A1%9B%E7%94%9F%E7%B4%99%E9%82%84%E5%89%A9%E5%B9%BE%E5%8C%85')).toEqual({ kind: 'ask', text: '衛生紙還剩幾包', voice: false, photo: false });
    expect(ok('lairen://ask?voice=1')).toEqual({ kind: 'ask', text: null, voice: true, photo: false });
    expect(ok('lairen://ask?photo=true')).toMatchObject({ photo: true });
    expect(ok('lairen://record?text=午餐+120')).toEqual({ kind: 'record', text: '午餐 120' });
    expect(ok('lairen://record')).toEqual({ kind: 'record', text: null });
    expect(ok('lairen://add-shopping?item=衛生紙&qty=2&unit=串')).toEqual({ kind: 'add-shopping', item: '衛生紙', qty: 2, unit: '串' });
    expect(ok('lairen://search?q=電池')).toEqual({ kind: 'search', q: '電池' });
    expect(ok('lairen://open/ledger')).toEqual({ kind: 'open', screen: 'ledger' });
    expect(ok('lairen://life/oil')).toEqual({ kind: 'life', source: 'oil' });
  });
  it('App Links 與路由形式', () => {
    expect(ok('https://lairen.example/ask?text=hi')).toMatchObject({ kind: 'ask', text: 'hi' });
    expect(ok('/open/plans')).toEqual({ kind: 'open', screen: 'plans' });
    // 後來加入的畫面：電子寵物、小工具、家庭訊息
    expect(ok('lairen://open/pet')).toEqual({ kind: 'open', screen: 'pet' });
    expect(ok('lairen://open/tools')).toEqual({ kind: 'open', screen: 'tools' });
    expect(ok('lairen://open/messages')).toEqual({ kind: 'open', screen: 'messages' });
    expect(linkScreenHref('messages')).toBe('/messages');
    expect(ok('lairen://open/due')).toEqual({ kind: 'open', screen: 'due' });
    expect(linkScreenHref('notifications')).toBe('/notifications');
    // 畫面所屬模組：模組沒開啟時面板不開（核心畫面為 null）
    expect(linkScreenModule('pet')).toBe('pet');
    expect(linkScreenModule('due')).toBe('inventory');
    expect(linkScreenModule('messages')).toBeNull();
    expect(ok('lairen:///search?q=米')).toEqual({ kind: 'search', q: '米' });
  });
  it('去除控制字元與方向控制字元', () => {
    expect(cleanLinkText('午餐\u0000‮ 120\n')).toBe('午餐 120');
    expect(ok('lairen://ask?text=%E5%8D%88%E9%A4%90%00%0A120')).toMatchObject({ text: '午餐 120' });
  });
  it('拒絕：長度、未知指令或參數、金鑰與同步設定', () => {
    expect(reason(`lairen://ask?text=${'字'.repeat(201)}`)).toBe('文字超過 200 字');
    expect(reason('lairen://delete?id=1')).toBe('不認得的指令');
    expect(reason('lairen://ask?text=a&auto=1')).toBe('不認得的參數：auto');
    expect(reason('lairen://ask?apiKey=abc')).toBe('不接受金鑰或同步設定類參數');
    expect(reason('lairen://ask?relayUrl=http://x')).toBe('不接受金鑰或同步設定類參數');
    expect(reason('lairen://ask?text=sk-abcdefghijklmnop')).toBe('不接受金鑰或同步設定類參數');
    expect(reason('lairen://ask?text=AIzaSyA1234567890abcdefghijklmn')).toBe('不接受金鑰或同步設定類參數');
    expect(reason('lairen://open/security')).toBe('不認得的畫面');
    expect(reason('lairen://open/ledger/personal')).toBe('不認得的畫面');
    expect(reason('lairen://add-shopping?item=x&qty=0')).toBe('數量需在 1–9999');
    expect(reason('lairen://add-shopping?item=x&qty=1e3')).toBe('數量格式錯誤');
    expect(reason('lairen://search?q=')).toBe('缺少搜尋文字');
    expect(reason('javascript://alert(1)')).toBe('不支援的連結');
    expect(reason('lairen://ask?text=%E0%A4%A')).toBe('連結格式錯誤');
    expect(reason('lairen://ask?text=a&text=b')).toBe('參數重複：text');
    expect(reason('x'.repeat(2000))).toBe('連結太長');
  });
  it('個人帳不能由外部開啟：家計簿只開共用帳的路由', () => {
    expect(linkScreenHref('ledger')).toBe('/ledger');
  });
  it('日誌只記類型、不記內容', () => {
    expect(linkLogLabel(parseLairenLink('lairen://record?text=午餐 120'))).toBe('link:record');
    expect(linkLogLabel(parseLairenLink('lairen://ask?token=x'))).toBe('link:rejected');
  });
  it('說明頁範例都解析得通', () => {
    for (const e of LINK_EXAMPLES) expect(parseLairenLink(e.url).ok).toBe(true);
  });
});
