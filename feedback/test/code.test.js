// Apps Script（feedback/Code.js）測試：node --test feedback/test
// 先建置 @home/shared（npx tsc -p packages/shared），比對遮罩規則是否與 App 同步。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const gs = require('../Code.js');
const shared = require(path.join(__dirname, '../../packages/shared/dist'));

const client = crypto.createHash('sha256').update('r1').digest('hex');
const NOW = Date.parse('2026-11-26T12:00:00Z');

/** 模擬 Apps Script 服務 */
function mockEnv(props = {}) {
  const store = { GITHUB_TOKEN: 'github_pat_TESTTOKEN_0123456789abcdefghij', ...props };
  const calls = { fetch: [], files: [], sharing: 0 };
  let nextIssue = 100;
  let status = 201;
  const env = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = v; },
      deleteProperty: (k) => { delete store[k]; },
      getKeys: () => Object.keys(store),
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: { fetch: (url, opts) => {
      calls.fetch.push({ url, opts });
      return { getResponseCode: () => status, getContentText: () => JSON.stringify({ number: nextIssue++ }) };
    } },
    Utilities: { base64Decode: (s) => [...Buffer.from(s, 'base64')], newBlob: (bytes, mime, name) => ({ bytes, mime, name }) },
    DriveApp: { getFolderById: (id) => ({ createFile: (blob) => { calls.files.push({ folder: id, ...blob }); return { getId: () => 'file-1', setSharing: () => { calls.sharing++; } }; } }) },
  };
  return { env, store, calls, setStatus: (s) => { status = s; } };
}
const payload = (o = {}) => JSON.stringify({ v: 1, client, title: '[回報] 閃退', body: '## 發生什麼事\n打開就閃退', appVersion: '1.0.0', ...o });

test('遮罩規則與 @home/shared 同步（redact 與 scrub）', () => {
  const corpus = [
    'Bearer abcdefgh12345678 與 sk-ant-api03-abcdefghijkl 與 AIzaSyA1234567890abcdefghijklmn',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlMTIz',
    'ghp_abcdefghijklmnopqrstuvwxyz0123 github_pat_11ABCDEFG0123456789_abcdefghij',
    'token=abcdef123456&key=zzzzzzzz "apiKey": "abcdefgh"',
    'homeinv1:eyJrZXkiOiJhYmMifQ homeinvbak1:abc-_+/=',
    '-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----', // check-secrets: allow
    'AB12345678 AB-12345678 寄給 user@example.com 打 0912-345-678 或 (02)2345-6789 或 02-2345-6789',
    'NT$ 1,280、$99.5、320 元、5塊',
    'https://api.example.com/v1/x?token=abc http://192.168.1.2:8787/ops ws://10.0.0.1/live https://[::1]:8080/a',
    '0b9c2f1e-1111-4222-8333-444455556666 a1b2c3d4e5f60718 0123456789abcdef0123456789abcdef01234567',
    '8.8.8.8 192.168.0.5 172.16.3.4 ::1 2001:db8::1 fe80:0:0:0:1:2:3:4 25.0330, 121.5654 12:34:56',
    '/data/user/0/tw.lairen.app/files /storage/emulated/0/DCIM /Users/rocky/x /home/claude/y C:\\Users\\rocky\\a file:///tmp/x',
    '一般中文訊息・同步完成・中繼・拉 3 推 1・820ms',
    // issue 106 通訊錄
    'tel:+886912345678 sms:+886912345678?body=hi 0223456789 +886 2 2345 6789 886912345678 https://wa.me/886912345678 https://line.me/ti/p/~chen_fix t.me/chen_fix https://m.me/chen.fix',
    '權杖 Xy3_kP9qLmN2vB7tR4wZ8cD1fG6hJ0aE 與 -Xy3kP9qLmN2vB7tR4wZ8cD1 與 ReferenceErrorHappened 與 abc123def456ghi789jkl0',
    '同步失敗 http://192.168.1.20:8787/h/abc/ops?token=[已遮蔽:token] [已遮蔽:amount] https://a.example.com/x[1]',
  ];
  for (const s of corpus) {
    assert.equal(gs.redact(s), shared.redact(s), `redact 不同：${s}`);
    assert.equal(gs.scrub(s), shared.scrub(s), `scrub 不同：${s}`);
  }
});

test('格式驗證與大小上限', () => {
  const ok = JSON.parse(payload());
  assert.equal(gs.payloadProblem(ok), null);
  assert.equal(gs.payloadProblem({ ...ok, v: 2 }), '格式版本不正確');
  assert.equal(gs.payloadProblem({ ...ok, client: 'x' }), '回報 id 不正確');
  assert.equal(gs.payloadProblem({ ...ok, body: '中'.repeat(7000) }), '內容超過 20 KB');
  assert.equal(gs.payloadProblem({ ...ok, screenshot: { mime: 'image/gif', data: 'AAAA' } }), '截圖格式只接受 JPEG 或 PNG');
  assert.equal(gs.payloadProblem({ ...ok, screenshot: { mime: 'image/png', data: 'A'.repeat(1_400_000) } }), '截圖超過 1 MB');
  assert.equal(gs.payloadProblem({ ...ok, screenshot: { mime: 'image/png', data: '<script>' } }), '截圖格式不正確');
  assert.equal(gs.payloadProblem(null), '格式不正確');
});

test('開 issue：標 bug、待確認，內容再遮罩一次，權杖只在標頭', () => {
  const { env, calls } = mockEnv();
  const r = gs.handle(env, payload({ body: '打開 https://x.example.com/a?token=abcdefghij 後閃退，付了 NT$ 500，sk-ant-abcdefghijkl' }), NOW);
  assert.deepEqual(r, { ok: true, issue: 100 });
  const { url, opts } = calls.fetch[0];
  assert.equal(url, 'https://api.github.com/repos/rockyweng75/lairen-ai/issues');
  const sent = JSON.parse(opts.payload);
  assert.deepEqual(sent.labels, ['bug', '待確認']);
  assert.ok(!sent.body.includes('token=abcdefghij') && !sent.body.includes('NT$ 500') && !sent.body.includes('sk-ant-'));
  assert.ok((sent.body.match(/[\w.-]+\.example\.com/g) ?? []).some((h) => h === 'x.example.com'));
  assert.ok(!JSON.stringify(sent).includes('github_pat_'));
  assert.equal(opts.headers.Authorization, 'Bearer github_pat_TESTTOKEN_0123456789abcdefghij');
});

test('沒有 GITHUB_TOKEN：不送出', () => {
  const m = mockEnv({ GITHUB_TOKEN: '' });
  assert.deepEqual(gs.handle(m.env, payload(), NOW), { ok: false, error: '回報服務尚未設定' });
  assert.equal(m.calls.fetch.length, 0);
});

test('FEEDBACK_KEY：不符就拒絕', () => {
  const { env } = mockEnv({ FEEDBACK_KEY: 'k1' });
  assert.equal(gs.handle(env, payload(), NOW).ok, false);
  assert.equal(gs.handle(env, payload({ key: 'k1' }), NOW).ok, true);
});

test('限流：每個 client 每天 5 次、全部合計上限、隔天重算', () => {
  const { env, store } = mockEnv({ DAILY_LIMIT: '7' });
  for (let i = 0; i < 5; i++) assert.equal(gs.handle(env, payload(), NOW).ok, true);
  const sixth = gs.handle(env, payload(), NOW);
  assert.equal(sixth.ok, false);
  assert.equal(sixth.limited, true);
  const other = crypto.createHash('sha256').update('r2').digest('hex');
  assert.equal(gs.handle(env, payload({ client: other }), NOW).ok, true);
  assert.equal(gs.handle(env, payload({ client: other }), NOW).ok, true);
  assert.match(gs.handle(env, payload({ client: other }), NOW).error, /今天的回報已達上限/);
  // 隔天：計數重來，舊的計數刪掉
  assert.equal(gs.handle(env, payload(), NOW + 24 * 3600_000).ok, true);
  assert.deepEqual(Object.keys(store).filter((k) => k.startsWith('quota.')), ['quota.2026-11-27']);
});

test('截圖：存到資料夾、不分享，issue 只寫檔名（沒有連結）', () => {
  const { env, calls } = mockEnv({ DRIVE_FOLDER_ID: 'folder-1' });
  const data = Buffer.from('fakepng').toString('base64');
  const r = gs.handle(env, payload({ screenshot: { mime: 'image/png', data } }), NOW);
  assert.equal(r.ok, true);
  assert.equal(calls.files.length, 1);
  assert.equal(calls.files[0].folder, 'folder-1');
  assert.match(calls.files[0].name, /^fb-20261126T120000-[0-9a-f]{8}\.png$/);
  assert.equal(calls.sharing, 0);
  const body = JSON.parse(calls.fetch[0].opts.payload).body;
  assert.ok(body.includes('已附截圖（僅開發者可見）'));
  assert.ok(body.includes(calls.files[0].name));
  assert.ok(!/drive\.google\.com|https?:\/\//.test(body.split('---')[0]));
});

test('截圖：沒設定資料夾就不收', () => {
  const { env, calls } = mockEnv();
  const r = gs.handle(env, payload({ screenshot: { mime: 'image/jpeg', data: 'AAAA' } }), NOW);
  assert.equal(r.ok, true);
  assert.equal(calls.files.length, 0);
  assert.ok(JSON.parse(calls.fetch[0].opts.payload).body.includes('未保存'));
});

test('GitHub 失敗：回傳錯誤、不洩漏細節', () => {
  const m = mockEnv();
  m.setStatus(401);
  assert.deepEqual(gs.handle(m.env, payload(), NOW), { ok: false, error: '建立回報失敗，請稍後再試' });
});

test('壞掉的 JSON', () => {
  const { env } = mockEnv();
  assert.deepEqual(gs.handle(env, '{', NOW), { ok: false, error: '格式不正確' });
});
