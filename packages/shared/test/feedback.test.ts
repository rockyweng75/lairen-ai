import { describe, expect, it } from 'vitest';
import {
  aliasFor, collectNames, DIAG_LIMIT, DIAG_MAX_AGE_MS, feedbackClient, feedbackPayloadProblem, feedbackQuota, feedbackStatusOf, FEEDBACK_MAX_BYTES,
  isoSecond, newAliasState, normalizeAliasState, normalizeDiag, obfuscate, prepareNames, pruneDiag, renderReport, reportSections, reportTitle,
  sanitizeRoute, scrub, stripUrls, utf8Bytes, syncDiagMessage, fetchDiagMessage, type DiagEntry,
} from '../src/feedback';

const SALT = 'salt-0123456789abcdef';
const entry = (at: number, msg = 'x', cat: DiagEntry['cat'] = 'app'): DiagEntry => ({ at: isoSecond(at), level: 'info', cat, msg });

describe('日誌環狀緩衝與保存期限', () => {
  const now = Date.parse('2026-11-26T12:00:00Z');
  it('只留最近 300 筆', () => {
    const list = Array.from({ length: 350 }, (_, i) => entry(now - (350 - i) * 1000, `#${i}`));
    const out = pruneDiag(list, now);
    expect(out).toHaveLength(DIAG_LIMIT);
    expect(out[0].msg).toBe('#50');
    expect(out.at(-1)!.msg).toBe('#349');
  });
  it('超過 2 天的丟掉、時間壞掉的丟掉', () => {
    const out = pruneDiag([entry(now - DIAG_MAX_AGE_MS - 1000, 'old'), entry(now - 1000, 'new'), { ...entry(now), at: 'bad' }], now);
    expect(out.map((e) => e.msg)).toEqual(['new']);
  });
  it('isoSecond 到秒', () => expect(isoSecond(Date.parse('2026-11-26T12:00:00.789Z'))).toBe('2026-11-26T12:00:00Z'));
  it('normalizeDiag 丟掉格式不對的', () => {
    expect(normalizeDiag([entry(now), { at: 'x', level: 'boom', cat: 'app', msg: '' }, null, 'x'])).toHaveLength(1);
    expect(normalizeDiag('nope')).toEqual([]);
  });
});

describe('路由麵包屑', () => {
  it.each([
    ['/item/0b9c2f1e-1111-4222-8333-444455556666', '/item/:id'],
    ['/item/abc123?from=scan', '/item/:id'],
    ['/ledger/report', '/ledger/report'],
    ['/plans/2026-11-26', '/plans/:id'],
    ['/vehicle/衛生紙', '/vehicle/:id'],
    ['/purchase/42#top', '/purchase/:id'],
    ['/', '/'],
  ])('%s → %s', (a, b) => expect(sanitizeRoute(a)).toBe(b));
});

describe('模糊化', () => {
  it('網址只留主機，私有網段＝家用網路', () => {
    expect(stripUrls('GET https://api.example.com/v1/items/42?token=abc 失敗')).toBe('GET api.example.com 失敗');
    expect(stripUrls('http://192.168.1.20:8787/households/x/ops')).toBe('家用網路');
    expect(stripUrls('ws://user:pw@10.0.0.2/live')).toBe('家用網路');
    // redact 先遮過權杖的網址（errorLog 已遮蔽）：整段一起去掉
    expect(stripUrls('同步失敗 http://192.168.1.20:8787/h/abc/ops?token=[已遮蔽:token] 重試')).toBe('同步失敗 家用網路 重試');
  });
  it('UUID 保留前 4 碼、長 hex id 截斷', () => {
    const r = obfuscate('找不到 0b9c2f1e-1111-4222-8333-444455556666 與 a1b2c3d4e5f60718');
    expect(r.text).toBe('找不到 0b9c… 與 a1b2…');
  });
  it('金額、權杖、Email 走 redact', () => {
    const r = obfuscate('付了 NT$ 1,280 和 320 元，Bearer abcdefgh12345678，寄到 a@b.co').text;
    expect(r).not.toMatch(/1,280|320 元|abcdefgh12345678|a@b\.co/);
    expect(r).toContain('[已遮蔽:amount]');
  });
  it('IP：私有網段換成家用網路、其他 [IP]；座標 [座標]', () => {
    expect(obfuscate('連 192.168.0.5 與 8.8.8.8 與 ::1、2001:db8::1，位置 25.0330, 121.5654').text).toBe('連 家用網路 與 [IP] 與 家用網路、[IP]，位置 [座標]');
  });
  it('時間不會被當成 IPv6', () => expect(obfuscate('11-26 12:34:56 I 進入背景').text).toBe('11-26 12:34:56 I 進入背景'));
  it('檔案路徑去掉使用者目錄', () => {
    expect(obfuscate('at /data/user/0/tw.lairen.app/files/db 與 /storage/emulated/0/DCIM 與 /Users/rocky/x 與 C:\\Users\\rocky\\a').text)
      .toBe('at ~/files/db 與 ~/DCIM 與 ~/x 與 ~\\a');
  });
  it('名稱換代號：同一名稱代號固定、長的先換、不分大小寫', () => {
    const aliases = newAliasState(SALT);
    const names = prepareNames([{ name: '衛生紙', kind: '物品' }, { name: '衛生紙大包', kind: '物品' }, { name: '爸爸', kind: '成員' }, { name: 'Costco', kind: '商店' }, { name: '我', kind: '成員' }]);
    const a = obfuscate('爸爸 把 衛生紙大包 和 衛生紙 放進 costco 的袋子，我知道', { names, aliases });
    expect(a.text).toBe('成員#1 把 物品#1 和 物品#2 放進 商店#1 的袋子，我知道');
    expect(a.changed).toBe(true);
    const b = obfuscate('衛生紙 又沒了', { names, aliases });
    expect(b.text).toBe('物品#2 又沒了');
    expect(b.changed).toBe(false);
  });
  it('對照表只存加鹽雜湊與代號，不存名稱本身', () => {
    const aliases = newAliasState(SALT);
    aliasFor(aliases, '物品', '黑松沙士');
    const json = JSON.stringify(aliases);
    expect(json).not.toContain('黑松沙士');
    expect(Object.values(aliases.map)).toEqual(['物品#1']);
    // 換了鹽值，雜湊就不同（鹽值不送出，別人無法用常見名稱反查）
    const other = newAliasState('another-salt-0123456');
    aliasFor(other, '物品', '黑松沙士');
    expect(Object.keys(other.map)[0]).not.toBe(Object.keys(aliases.map)[0]);
  });
  it('normalizeAliasState：壞掉的重建', () => {
    expect(normalizeAliasState(null, () => SALT).salt).toBe(SALT);
    expect(normalizeAliasState({ v: 1, salt: 'short', map: {} }, () => SALT).salt).toBe(SALT);
  });
  it('scrub（Apps Script 同步規則）不換名稱但做其他所有步驟', () => {
    expect(scrub('https://x.example.com/a?key=1 192.168.1.1 0b9c2f1e-1111-4222-8333-444455556666 NT$5')).toBe('x.example.com 家用網路 0b9c… [已遮蔽:amount]');
  });
});

describe('收集名稱', () => {
  it('家庭、成員、物品、位置、帳目、商店、車輛、計劃；略過金鑰表與太短的', () => {
    const names = collectNames({
      household: { h: { name: '甜蜜的家' } },
      member: { m: { displayName: '爸爸' } },
      item: { i: { name: '黑松沙士', note: '冰箱第二層' } },
      location: { l: { name: '儲藏室' } },
      ledgerEntry: { t: { note: '全聯採買' } },
      purchase: { p: { store: '好市多' } },
      vehicle: { v: { name: '小白', plate: 'ABC-1234' } },
      planEvent: { e: { title: '牙醫回診' } },
      keyring: { k: { name: 'should-skip' } },
      shopping: { s: { freeText: 'A' } },
      recurringBill: { b: { name: '大樓管理費' } },
      anniversary: { a: { name: '結婚紀念日' } },
      message: { g: { text: '晚上吃火鍋' } },
      pet: { p: { name: '糰子' } },
    }, [{ name: '咖啡', kind: '帳目' }]);
    const map = Object.fromEntries(names.map((n) => [n.name, n.kind]));
    expect(map).toMatchObject({ 甜蜜的家: '家庭', 爸爸: '成員', 黑松沙士: '物品', 冰箱第二層: '物品', 儲藏室: '位置', 全聯採買: '帳目', 好市多: '商店', 小白: '車輛', 'ABC-1234': '車輛', 牙醫回診: '計劃', 咖啡: '帳目', 大樓管理費: '帳目', 結婚紀念日: '計劃', 晚上吃火鍋: '名稱', 糰子: '名稱' });
    expect(map['should-skip']).toBeUndefined();
    expect(map.A).toBeUndefined();
  });
});

describe('回報內容組裝', () => {
  const now = Date.parse('2026-11-26T12:00:00Z');
  const names = prepareNames([{ name: '黑松沙士', kind: '物品' }, { name: '爸爸', kind: '成員' }, { name: '甜蜜的家', kind: '家庭' }]);
  const logs: DiagEntry[] = [
    { at: isoSecond(now - 3000), level: 'error', cat: 'error', msg: 'TypeError: 讀不到 黑松沙士 的庫存 sk-ant-abcdefghijklmnop' },
    { at: isoSecond(now - 2000), level: 'info', cat: 'nav', msg: '/item/:id' },
    { at: isoSecond(now - 1000), level: 'info', cat: 'sync', msg: '同步失敗・中繼・HTTP 401・家用網路・1.2s' },
  ];
  const input = { description: '爸爸 新增 黑松沙士 後閃退，花了 NT$ 99', steps: '打開 甜蜜的家 的物品頁', env: { appVersion: '1.0.0', os: 'android', osVersion: 34, model: 'Pixel 8', screen: '/item/0b9c2f1e-1111-4222-8333-444455556666?x=1' }, logs };

  it('分段：描述、重現、環境、日誌依類別', () => {
    const s = reportSections(input, { names, aliases: newAliasState(SALT) });
    expect(s.map((x) => x.id)).toEqual(['description', 'steps', 'env', 'log-error', 'log-nav', 'log-sync']);
    expect(s[2].body).toContain('目前畫面：/item/:id');
  });
  it('不勾附上日誌就沒有日誌段落', () => {
    expect(reportSections({ ...input, includeLogs: false }).map((x) => x.id)).toEqual(['description', 'steps', 'env']);
  });
  it('輸出不含名稱、金鑰、權杖、金額；可刪掉段落', () => {
    const aliases = newAliasState(SALT);
    const s = reportSections(input, { names, aliases });
    const text = renderReport(s, { names, aliases, removed: ['steps'] });
    for (const bad of ['黑松沙士', '爸爸', '甜蜜的家', 'sk-ant-', 'NT$ 99', '0b9c2f1e-1111']) expect(text).not.toContain(bad);
    expect(text).not.toContain('怎麼重現');
    expect(text).toContain('物品#1');
    expect(text).toContain('## 日誌：錯誤與警告（1 筆）');
  });
  it('組裝時再模糊化一次：段落裡的原文（例如之後才知道的名稱）也會被換掉', () => {
    const s = reportSections(input); // 沒有名稱表
    expect(s[0].body).toContain('黑松沙士');
    const text = renderReport(s, { names, aliases: newAliasState(SALT) });
    expect(text).not.toContain('黑松沙士');
  });
  it('超過 20 KB 從最舊的日誌截掉，錯誤最後才截', () => {
    const many: DiagEntry[] = Array.from({ length: 300 }, (_, i) => ({ at: isoSecond(now - (300 - i) * 1000), level: 'info', cat: 'nav', msg: `/screen-${'a'.repeat(20)}/n${i} ${'很長的訊息'.repeat(20)}` }));
    const s = reportSections({ ...input, logs: [...logs, ...many] });
    const text = renderReport(s);
    expect(utf8Bytes(text)).toBeLessThanOrEqual(FEEDBACK_MAX_BYTES);
    expect(text).toContain('n299');
    expect(text).not.toContain('n0 ');
    expect(text).toContain('TypeError');
  });
  it('標題：描述第一行、模糊化', () => {
    expect(reportTitle('爸爸 閃退了\n細節', { names, aliases: newAliasState(SALT) })).toBe('[回報] 成員#1 閃退了');
  });
});

describe('限流與送出格式', () => {
  const now = Date.parse('2026-11-26T12:00:00Z');
  it('24 小時內最多 5 次', () => {
    const sent = [1, 2, 3, 4, 5].map((h) => now - h * 3600_000);
    const q = feedbackQuota(sent, now);
    expect(q.ok).toBe(false);
    expect(q.resetAt).toBe(now - 5 * 3600_000 + 24 * 3600_000);
    expect(feedbackQuota([...sent.slice(0, 4), now - 25 * 3600_000], now)).toMatchObject({ ok: true, remaining: 1 });
  });
  it('client 是 64 字 hex、和輸入不同', () => {
    const c = feedbackClient('report-id-1');
    expect(c).toMatch(/^[0-9a-f]{64}$/);
    expect(c).not.toBe(feedbackClient('report-id-2'));
  });
  it('payload 檢查', () => {
    const ok = { v: 1 as const, client: feedbackClient('x'), title: 't', body: 'b', appVersion: '1.0.0' };
    expect(feedbackPayloadProblem(ok)).toBeNull();
    expect(feedbackPayloadProblem({ ...ok, body: ' ' })).toBe('請描述發生什麼事');
    expect(feedbackPayloadProblem({ ...ok, body: 'x'.repeat(FEEDBACK_MAX_BYTES + 1) })).toBe('內容超過 20 KB');
    expect(feedbackPayloadProblem({ ...ok, screenshot: { mime: 'image/png', data: 'A'.repeat(1_400_000) } })).toBe('截圖超過 1 MB');
    expect(feedbackPayloadProblem({ ...ok, client: 'abc' })).toBe('回報 id 不正確');
  });
  it('狀態 JSON', () => {
    const j = { issues: { '12': { state: 'fixed', version: '1.0.3' }, '13': { state: 'weird' } } };
    expect(feedbackStatusOf(j, 12)).toEqual({ state: 'fixed', version: '1.0.3' });
    expect(feedbackStatusOf(j, 13)).toBeNull();
    expect(feedbackStatusOf(null, 1)).toBeNull();
  });
});

describe('日誌訊息格式', () => {
  it('同步：只有管道、筆數、狀態、主機、耗時', () => {
    expect(syncDiagMessage({ phase: 'start', kind: 'relay' })).toBe('同步開始・中繼');
    expect(syncDiagMessage({ phase: 'done', kind: 'relay', pulled: 3, pushed: 1, ms: 820 })).toBe('同步完成・中繼・拉 3 推 1・820ms');
    expect(syncDiagMessage({ phase: 'fail', kind: 'gdrive', status: 401, ms: 1200 })).toBe('同步失敗・雲端硬碟・HTTP 401・www.googleapis.com・1.2s');
    expect(syncDiagMessage({ phase: 'fail', kind: 'relay', url: 'http://192.168.1.5:8787/x?token=abc', ms: 10 })).toBe('同步失敗・中繼・連線失敗・家用網路・10ms');
    expect(syncDiagMessage({ phase: 'fail', kind: 'relay', url: 'https://relay.example.com/h/abc', status: 500, ms: 10 })).toBe('同步失敗・中繼・HTTP 500・relay.example.com・10ms');
  });
  it('外部資料', () => {
    expect(fetchDiagMessage({ source: 'weather', status: 'fresh', ms: 320 })).toBe('外部資料 weather：fresh・320ms');
    expect(fetchDiagMessage({ source: 'weather', status: 'error', error: 'http-503', ms: 2500 })).toBe('外部資料 weather：error http-503・2.5s');
  });
});
