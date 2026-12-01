import { describe, expect, it } from 'vitest';
import {
  actionFor, cleanContact, contactActions, contactSearchText, lineUrl, looksLikeVCard, mailtoUrl, matchContactName, messengerUrl, normalizePhone,
  parseVCard, smsUrl, telegramUrl, telUrl, toVCard, validateContact, whatsappUrl,
} from '../src';

describe('#106 電話正規化', () => {
  it('手機：各種寫法都變成 +886 與 0912-345-678', () => {
    for (const v of ['0912345678', '0912-345-678', '0912 345 678', '+886 912 345 678', '+886-912-345-678', '886912345678', '00886912345678', '+8860912345678', '０９１２３４５６７８']) {
      const p = normalizePhone(v);
      expect(p, v).toMatchObject({ dial: '+886912345678', display: '0912-345-678', kind: 'mobile' });
    }
  });
  it('市話：台北、台中、金門、分機', () => {
    expect(normalizePhone('02-2345-6789')).toMatchObject({ dial: '+886223456789', display: '(02) 2345-6789', kind: 'landline' });
    expect(normalizePhone('(02)23456789')).toMatchObject({ dial: '+886223456789' });
    expect(normalizePhone('+886 2 2345 6789')).toMatchObject({ dial: '+886223456789', kind: 'landline' });
    expect(normalizePhone('04-2225-1234')).toMatchObject({ dial: '+886422251234', display: '(04) 2225-1234' });
    expect(normalizePhone('037-123456')).toMatchObject({ dial: '+88637123456', display: '(037) 12-3456' });
    expect(normalizePhone('082-312345')).toMatchObject({ dial: '+88682312345', display: '(082) 31-2345' });
    expect(normalizePhone('02-2345-6789 #123')).toMatchObject({ dial: '+886223456789', ext: '123', display: '(02) 2345-6789 分機 123' });
    expect(normalizePhone('02 2345 6789 分機 45')?.ext).toBe('45');
  });
  it('國際碼與短碼', () => {
    expect(normalizePhone('+81 3-1234-5678')).toMatchObject({ dial: '+81312345678', kind: 'intl' });
    expect(normalizePhone('002-1-415-555-0100')).toMatchObject({ dial: '+14155550100', kind: 'intl' });
    expect(normalizePhone('119')).toMatchObject({ dial: '119', kind: 'short' });
    expect(normalizePhone('1999')).toMatchObject({ kind: 'short' });
  });
  it('看不懂的回 null', () => {
    for (const v of ['', 'abc', '12345', '0912-345', '09123456789', '+12', 'LINE: abc', '0123456789']) expect(normalizePhone(v), v).toBeNull();
  });
  it('tel: 只開撥號畫面、分機用逗號；簡訊只用一般 sms:，市話不行', () => {
    expect(telUrl('0912-345-678')).toBe('tel:+886912345678');
    expect(telUrl('02-2345-6789#123')).toBe('tel:+886223456789,123');
    expect(telUrl('119')).toBe('tel:119');
    expect(smsUrl('0912345678')).toBe('sms:+886912345678');
    expect(smsUrl('0912345678', '我到了')).toBe('sms:+886912345678?body=%E6%88%91%E5%88%B0%E4%BA%86');
    expect(smsUrl('02-2345-6789')).toBeNull();
  });
});

describe('#106 通訊軟體連結', () => {
  it('LINE：ID、官方帳號、網址', () => {
    expect(lineUrl('chen_fix88')).toBe('https://line.me/ti/p/~chen_fix88');
    expect(lineUrl('~chen.fix')).toBe('https://line.me/ti/p/~chen.fix');
    expect(lineUrl('@aircon')).toBe('https://line.me/R/ti/p/%40aircon');
    expect(lineUrl('https://line.me/ti/p/AbCdEf123')).toBe('https://line.me/ti/p/AbCdEf123');
    expect(lineUrl('https://lin.ee/xyz')).toBe('https://lin.ee/xyz');
    expect(lineUrl('http://line.me/ti/p/x')).toBeNull();
    expect(lineUrl('https://evil.example/line.me')).toBeNull();
    expect(lineUrl('有空格 的')).toBeNull();
    expect(lineUrl('abc')).toBeNull();
  });
  it('WhatsApp：電話轉 wa.me 數字', () => {
    expect(whatsappUrl('0912-345-678')).toBe('https://wa.me/886912345678');
    expect(whatsappUrl('+81 90 1234 5678')).toBe('https://wa.me/819012345678');
    expect(whatsappUrl('0912345678', '你好')).toBe('https://wa.me/886912345678?text=%E4%BD%A0%E5%A5%BD');
    expect(whatsappUrl('https://wa.me/886912345678')).toBe('https://wa.me/886912345678');
    expect(whatsappUrl('119')).toBeNull();
    expect(whatsappUrl('abc')).toBeNull();
  });
  it('Telegram、Messenger、Email', () => {
    expect(telegramUrl('@chen_fix')).toBe('https://t.me/chen_fix');
    expect(telegramUrl('https://t.me/chen_fix')).toBe('https://t.me/chen_fix');
    expect(telegramUrl('ab')).toBeNull();
    expect(telegramUrl('1abcdef')).toBeNull();
    expect(messengerUrl('chen.fix')).toBe('https://m.me/chen.fix');
    expect(messengerUrl('https://m.me/chen.fix')).toBe('https://m.me/chen.fix');
    expect(messengerUrl('a b')).toBeNull();
    expect(mailtoUrl('mom@example.com')).toBe('mailto:mom@example.com');
    expect(mailtoUrl('mom@')).toBeNull();
  });
  it('動作圖示列只列有填的；助手依管道挑動作', () => {
    const c = cleanContact({ name: '陳師傅', category: 'repair', phones: [{ number: '02-2345-6789' }, { number: '0912345678' }], line: 'chen_fix88', email: ' ' });
    const a = contactActions(c);
    expect(a.map((x) => x.kind)).toEqual(['call', 'sms', 'line']);
    expect(a[0]).toMatchObject({ url: 'tel:+886223456789', a11y: '撥號給陳師傅，(02) 2345-6789' });
    expect(a[1].url).toBe('sms:+886912345678');
    expect(actionFor(a, 'line')?.url).toBe('https://line.me/ti/p/~chen_fix88');
    expect(actionFor(a, 'call')?.kind).toBe('call');
    expect(actionFor(contactActions({ name: 'x', phones: [] }), 'call')).toBeNull();
    expect(contactActions({ name: 'x', phones: [{ number: '02-2345-6789' }] }).map((x) => x.kind)).toEqual(['call']);
  });
});

describe('#106 驗證、搜尋、名字比對', () => {
  it('驗證錯誤用中文說原因', () => {
    expect(validateContact(cleanContact({ name: '' }))).toBe('請輸入名稱');
    expect(validateContact(cleanContact({ name: '媽媽', phones: [{ number: '12345' }] }))).toContain('看不懂電話');
    expect(validateContact(cleanContact({ name: '媽媽', line: '有 空格' }))).toContain('LINE ID');
    expect(validateContact(cleanContact({ name: '媽媽', email: 'x@' }))).toContain('Email');
    expect(validateContact(cleanContact({ name: '媽媽', emergency: true }))).toBe('緊急聯絡人要有電話');
    expect(validateContact(cleanContact({ name: '媽媽', category: 'family', phones: [{ number: '0912345678' }], line: 'mom_line' }))).toBeNull();
  });
  it('cleanContact：去空白、未知分類變其他、連結去重', () => {
    const c = cleanContact({ name: ' 管委會 ', category: 'xx' as never, phones: [{ number: ' ' }], links: [{ type: 'item', id: 'a' }, { type: 'item', id: 'a' }, { type: 'bad' as never, id: 'b' }] });
    expect(c).toEqual({ name: '管委會', category: 'other', phones: [], links: [{ type: 'item', id: 'a' }] });
  });
  it('搜尋字串含各種電話寫法', () => {
    const t = contactSearchText(cleanContact({ name: '王醫師', category: 'medical', phones: [{ number: '+886 912 345 678' }] }));
    expect(t).toContain('0912-345-678');
    expect(t).toContain('0912345678');
    expect(t).toContain('醫療');
  });
  it('名字比對：完全、開頭、包含、去掉稱謂', () => {
    const list = [{ name: '陳師傅冷氣' }, { name: '媽媽' }, { name: '王小明醫師' }];
    expect(matchContactName(list, '媽媽')?.name).toBe('媽媽');
    expect(matchContactName(list, '陳師傅')?.name).toBe('陳師傅冷氣');
    expect(matchContactName(list, '王小明')?.name).toBe('王小明醫師');
    expect(matchContactName(list, '李醫生')).toBeNull();
    expect(matchContactName(list, '爸爸')).toBeNull();
  });
});

describe('#106 vCard', () => {
  it('匯出後再匯入內容不變', () => {
    const c = cleanContact({ name: '陳師傅, 冷氣', category: 'repair', phones: [{ number: '0912-345-678' }, { number: '02-2345-6789#12' }], line: 'chen_fix88', telegram: 'chen_fix', email: 'chen@example.com', address: '台北市大安區;仁愛路', note: '週日休息\n要先預約' });
    const v = toVCard(c);
    expect(v).toContain('TEL;TYPE=CELL:+886912345678');
    expect(v).toContain('X-SOCIALPROFILE;TYPE=line:https://line.me/ti/p/~chen_fix88');
    const [back] = parseVCard(v);
    expect(back.name).toBe('陳師傅, 冷氣');
    expect(back.phones.map((p) => normalizePhone(p.number)?.dial)).toEqual(['+886912345678', '+886223456789']);
    expect(back.line).toBe('chen_fix88');
    expect(back.telegram).toBe('chen_fix');
    expect(back.email).toBe('chen@example.com');
    expect(back.note).toBe('週日休息\n要先預約');
    expect(looksLikeVCard(v)).toBe(true);
  });
  it('解析手機分享的 vCard（2.1、折行、只有 N、多張）', () => {
    const text = 'BEGIN:VCARD\r\nVERSION:2.1\r\nN:王;小明;;;\r\nTEL;CELL:0912 345 678\r\nTEL;HOME:\r\n (02) 2345-6789\r\nEND:VCARD\r\nBEGIN:VCARD\nVERSION:3.0\nFN:管委會\nTEL:02-2700-1234\nEND:VCARD';
    const r = parseVCard(text);
    expect(r.map((c) => c.name)).toEqual(['王小明', '管委會']);
    expect(r[0].phones.map((p) => p.number)).toEqual(['0912 345 678', '(02) 2345-6789']);
    expect(parseVCard('隨便的文字')).toEqual([]);
    expect(looksLikeVCard('BEGIN:VCARD')).toBe(false);
  });
});

import { redact, scrubOnlineRequest } from '../src';

describe('#106 聯絡人資料不外流', () => {
  it('回報日誌：各種電話寫法與通訊軟體連結都遮掉', () => {
    const log = [
      '撥號 tel:+886912345678 失敗', 'sms:+886912345678?body=hi', '0912345678', '0912-345-678', '+886 912 345 678', '02-2345-6789', '(02)2345-6789',
      '0223456789', '+886 2 2345 6789', 'https://wa.me/886912345678', 'https://line.me/ti/p/~chen_fix88', 'https://line.me/R/ti/p/%40aircon', 't.me/chen_fix', 'https://m.me/chen.fix', 'mom@example.com',
    ].join(' | ');
    const out = redact(log);
    for (const leak of ['912345678', '2345-6789', '23456789', 'chen_fix', 'aircon', 'chen.fix', 'mom@example']) expect(out, leak).not.toContain(leak);
    expect(out).toContain('[已遮蔽:phone]');
    expect(out).toContain('[已遮蔽:account]');
    // 一般數字（數量、日期）不誤遮
    expect(redact('用了 2 包，2026-12-01 10:00')).toBe('用了 2 包，2026-12-01 10:00');
  });
  it('線上模型：電話與帳號兩邊都遮，名稱只從附加內容移除', () => {
    const { req, removed } = scrubOnlineRequest(
      { system: '家裡的物品：冷氣、陳師傅冷氣濾網\n聯絡人 陳師傅 0912-345-678', text: '打給 0912-345-678 或 LINE chen_fix88', images: [] } as never,
      { secrets: [], circle: [], allow: ['冷氣', '陳師傅冷氣濾網'], contacts: ['陳師傅', '媽媽'], contactInfo: ['0912-345-678', '0912345678', '+886912345678', 'chen_fix88'] },
    );
    expect(req.text).toBe('打給 [已移除:聯絡人] 或 LINE [已移除:聯絡人]');
    expect(req.system).not.toContain('0912');
    expect(req.system).toContain('陳師傅冷氣濾網'); // 自家物品同名（包含）時保留
    expect(removed).toContain('contact');
  });
});
