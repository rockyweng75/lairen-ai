// 公開 JSON 產生器（feedback/public.js）測試；輸出要能被 App 端 parseSupportPublic 解析
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildPublic, fetchIssues } = require('../public.js');
const shared = require(path.join(__dirname, '../../packages/shared/dist'));

const NOW = Date.parse('2026-12-11T00:00:00Z');
const issue = (n, o = {}) => ({ number: n, title: `t${n}`, state: 'open', state_reason: null, labels: [], body: '', created_at: '2026-12-01T00:00:00Z', ...o });

test('許願：票數取自內文標記、狀態依標籤與關閉原因、去掉 [許願] 前綴', () => {
  const j = buildPublic({
    now: NOW, goals: {},
    issues: [
      issue(1, { title: '[許願] 匯出 Excel', labels: [{ name: 'wish' }], body: '說明\n<!-- lairen-votes: 7 -->' }),
      issue(2, { labels: ['wish', '已排入'], body: '<!--lairen-votes:3-->' }),
      issue(3, { labels: [{ name: 'wish' }, { name: '評估中' }] }),
      issue(4, { labels: [{ name: 'wish' }], state: 'closed', state_reason: 'completed' }),
      issue(5, { labels: [{ name: 'wish' }], state: 'closed', state_reason: 'not_planned' }),
      issue(6, { labels: [{ name: 'wish' }], pull_request: {} }),
    ],
  });
  assert.deepEqual(j.wishes.map((w) => [w.issue, w.votes, w.state]), [[1, 7, 'wish'], [2, 3, 'planned'], [5, 0, 'declined'], [4, 0, 'done'], [3, 0, 'evaluating']]);
  assert.equal(j.wishes[0].title, '匯出 Excel');
  assert.ok(!JSON.stringify(j).includes('說明'), '不含 issue 內文');
});

test('回報狀態：開著、已修好（里程碑版本）、不處理', () => {
  const j = buildPublic({
    now: NOW, goals: {},
    issues: [
      issue(10, { labels: [{ name: 'bug' }] }),
      issue(11, { labels: [{ name: 'bug' }], state: 'closed', state_reason: 'completed', milestone: { title: '1.0.3' } }),
      issue(12, { labels: [{ name: 'bug' }], state: 'closed', state_reason: 'not_planned' }),
    ],
  });
  assert.deepEqual(j.issues, { 10: { state: 'open' }, 11: { state: 'fixed', version: '1.0.3' }, 12: { state: 'closed' } });
  assert.deepEqual(shared.feedbackStatusOf(j, 11), { state: 'fixed', version: '1.0.3' });
});

test('集資進度：壞掉的項目略過；輸出可被 App 解析', () => {
  const j = buildPublic({ now: NOW, issues: [issue(1, { labels: ['wish'], body: '<!-- lairen-votes: 2 -->' })], goals: { relay: { raised: 1200, target: 30000 }, platforms: { raised: -1, target: 10 }, features: { raised: 5, target: 0 }, other: { raised: 1, target: 1 } } });
  assert.deepEqual(j.goals, { relay: { raised: 1200, target: 30000 } });
  const p = shared.parseSupportPublic(JSON.parse(JSON.stringify(j)));
  assert.equal(p.wishes[0].votes, 2);
  assert.deepEqual(p.goals.relay, { raised: 1200, target: 30000 });
  assert.equal(p.updatedAt, '2026-12-11T00:00:00.000Z');
});

test('repo 裡的 goals.json 可以解析（擁有者手動更新）', () => {
  const goals = require('../goals.json');
  const j = buildPublic({ now: NOW, issues: [], goals });
  assert.ok(Object.keys(j.goals).every((k) => ['relay', 'platforms', 'features'].includes(k)));
});

test('讀 issue：分頁、去重、token 只放標頭、失敗丟錯', async () => {
  const calls = [];
  const pages = { wish: [Array.from({ length: 100 }, (_, i) => issue(i + 1)), [issue(101)]], bug: [[issue(1), issue(200)]] };
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    const u = new URL(url);
    return { ok: true, json: async () => pages[u.searchParams.get('labels')][Number(u.searchParams.get('page')) - 1] ?? [] };
  };
  const list = await fetchIssues({ repo: 'o/r', token: 'tok', fetchImpl });
  assert.equal(list.length, 102);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => !c.url.includes('tok') && c.opts.headers.Authorization === 'Bearer tok'));
  await assert.rejects(fetchIssues({ repo: 'o/r', fetchImpl: async () => ({ ok: false, status: 403 }) }), /403/);
});
