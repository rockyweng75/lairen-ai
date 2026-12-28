import { describe, expect, it } from 'vitest';
import { INTENT_DEFS } from '../src/ai/intentCatalog';
import { intentSystemPrompt, ruleConfident, ruleParse } from '../src/ai/intent';
import {
  addKnown, assessSecurity, installSource, normalizeKnown, phoneSecurityRule, removeKnown, removeSteps, securitySummary,
  type SecurityApp,
} from '../src/ai/phoneSecurity';

const today = '2026-12-28';
const p = (s: string) => ruleParse(s, { today, items: ['衛生紙'] });
const app = (pkg: string, o: Partial<SecurityApp> = {}): SecurityApp => ({ pkg, label: pkg.split('.').pop()!, installer: null, system: false, cert: 'aa'.repeat(16), ...o });

describe('#292 說法判斷', () => {
  it('手機安全（目錄例句＋更多說法）', () => {
    const list = [...INTENT_DEFS.phone_security.examples, '手機被監控了嗎', '是不是被裝了間諜軟體', '有沒有可疑的程式', '有人在偷看我的手機', '幫我做資安健檢', '手機會不會被駭'];
    expect(list.map((s) => [s, p(s).intent])).toEqual(list.map((s) => [s, 'phone_security']));
    expect(ruleConfident(p('有沒有木馬'))).toBe(true);
  });
  it('易混淆：目錄反例逐句驗證', () => {
    for (const c of INTENT_DEFS.phone_security.confusions) expect([c.input, p(c.input).intent]).toEqual([c.input, c.intent]);
    expect(p('打開安全設定')).toMatchObject({ intent: 'navigate', target: 'security' });
    expect(phoneSecurityRule('今天天氣如何')).toBe(false);
    expect(phoneSecurityRule('安全設定在哪')).toBe(false);
    // 跟手機無關的中毒、病毒、偷看
    for (const x of ['他食物中毒了', '流感病毒好可怕', '被偷看日記', '小孩是不是中毒了', '電腦中毒了']) expect([x, phoneSecurityRule(x)]).toEqual([x, false]);
  });
  it('只用內建規則：系統指令不列 phone_security', () => {
    expect(intentSystemPrompt(today)).not.toContain('phone_security');
  });
});

describe('#292 安裝來源', () => {
  it('Play、其他商店、不明來源、手機內建', () => {
    expect(installSource(app('a.b', { installer: 'com.android.vending' }))).toBe('play');
    expect(installSource(app('a.b', { installer: 'com.sec.android.app.samsungapps' }))).toBe('store');
    expect(installSource(app('a.b', { installer: 'com.google.android.packageinstaller' }))).toBe('unknown');
    expect(installSource(app('a.b', { installer: 'jp.naver.line.android' }))).toBe('unknown');
    expect(installSource(app('a.b'))).toBe('unknown');
    expect(installSource(app('a.b', { system: true }))).toBe('system');
    expect(installSource(app('com.google.android.marvin.talkback', { installer: 'com.android.vending' }))).toBe('system');
  });
});

describe('#292 assessSecurity 分級', () => {
  const trojan = app('com.evil.video', { label: 'AI 影片', installer: 'com.google.android.packageinstaller', installedAt: Date.UTC(2026, 11, 20, 2) });
  const playApp = app('com.tool.reader', { label: '閱讀助手', installer: 'com.android.vending' });
  it('不明來源＋無障礙＝高風險；Play 商店陌生 App＝注意；手機內建不提醒', () => {
    const r = assessSecurity({ accessibility: [trojan, playApp, app('com.android.talk', { system: true })], admins: [], sms: null, dialer: null, adb: false }, []);
    expect(r.findings.map((f) => [f.key, f.level])).toEqual([['accessibility:com.evil.video', 'high'], ['accessibility:com.tool.reader', 'warn']]);
    expect(r.findings[0]).toMatchObject({ title: '「AI 影片」開了無障礙服務', source: 'unknown' });
    expect(r.findings[0].detail).toBe('能看到畫面上的字、幫你按按鈕，銀行木馬最常用。不明來源・2026/12/20 安裝');
    expect(r.clean).toEqual(['裝置管理員', '預設簡訊 App', '預設電話 App', 'USB 偵錯']);
    expect(r.unread).toEqual(['notification']);
    expect(securitySummary(r)).toBe('有 1 個要注意的 App，建議馬上處理');
  });
  it('裝置管理員、預設簡訊與電話、通知存取', () => {
    const r = assessSecurity({ admins: [trojan], sms: app('com.sms.fake', { label: '簡訊+' }), dialer: app('com.google.android.dialer', { installer: 'com.android.vending' }), notification: [playApp] }, []);
    expect(r.findings.map((f) => [f.key, f.level, f.title])).toEqual([
      ['admin:com.evil.video', 'high', '「AI 影片」開了裝置管理員'],
      ['sms:com.sms.fake', 'high', '「簡訊+」是預設簡訊 App'],
      ['notification:com.tool.reader', 'warn', '「閱讀助手」開了通知存取'],
    ]);
    expect(r.unread).toEqual(['accessibility', 'developer']);
  });
  it('我認得的不提醒；簽章變了重新提醒（高風險）', () => {
    const known = addKnown([], playApp);
    expect(assessSecurity({ accessibility: [playApp] }, known).findings).toEqual([]);
    const forged = { ...playApp, cert: 'bb'.repeat(16) };
    const r = assessSecurity({ accessibility: [forged] }, known);
    expect(r.findings[0]).toMatchObject({ level: 'high', certChanged: true });
    expect(r.findings[0].detail.startsWith('這個 App 的簽章和你認得的時候不一樣')).toBe(true);
    // 讀不到簽章時只比套件名稱
    expect(assessSecurity({ accessibility: [{ ...playApp, cert: null }] }, known).findings).toEqual([]);
  });
  it('USB 偵錯開著＝注意；都沒問題時說沒看到可疑的 App', () => {
    expect(assessSecurity({ adb: true }, []).findings).toMatchObject([{ key: 'developer', level: 'warn', title: 'USB 偵錯開著' }]);
    const ok = assessSecurity({ accessibility: [], admins: [], sms: null, dialer: null, adb: false, notification: [] }, []);
    expect(securitySummary(ok)).toBe('沒有看到可疑的 App');
    expect(securitySummary(assessSecurity({ accessibility: [playApp] }, []))).toBe('有 1 個項目請確認是不是你裝的');
  });
});

describe('#292 我認得與移除步驟', () => {
  it('加入、更新、取消；存檔前驗證', () => {
    const a = app('com.a.b', { cert: 'AB'.repeat(16) });
    let list = addKnown([], a);
    list = addKnown(list, { ...a, cert: 'cd'.repeat(16) });
    expect(list).toEqual([{ pkg: 'com.a.b', cert: 'cd'.repeat(16), label: 'b' }]);
    expect(removeKnown(list, 'com.a.b')).toEqual([]);
    expect(normalizeKnown([{ pkg: 'com.a.b', cert: 'AB'.repeat(16), label: 'A' }, { pkg: 'com.a.b' }, { pkg: 'x y' }, null, { pkg: 'c.d', cert: 'zz' }])).toEqual([
      { pkg: 'com.a.b', cert: 'ab'.repeat(16), label: 'A' }, { pkg: 'c.d', cert: null, label: 'c.d' },
    ]);
    expect(normalizeKnown('x')).toEqual([]);
  });
  it('移除步驟：先關權限再解除安裝', () => {
    expect(removeSteps('accessibility')[0]).toContain('無障礙');
    expect(removeSteps('admin')[0]).toContain('裝置管理員');
    expect(removeSteps('accessibility').at(-2)).toBe('按「解除安裝」');
  });
});
