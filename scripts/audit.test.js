const test = require('node:test');
const assert = require('node:assert/strict');
const { rootAdvisories, judge } = require('./audit');

const report = { vulnerabilities: {
  xcode: { via: ['simple-plist'] },
  plist: { via: [{ name: 'plist', severity: 'high', url: 'https://github.com/advisories/GHSA-aaaa' }] },
  foo: { via: [{ name: 'foo', severity: 'critical', url: 'https://github.com/advisories/GHSA-bbbb' }, { name: 'foo', severity: 'moderate', url: 'https://github.com/advisories/GHSA-cccc' }] },
} };

test('只取 high 以上的根源漏洞', () => {
  assert.deepEqual(rootAdvisories(report).map((a) => a.id).sort(), ['GHSA-aaaa', 'GHSA-bbbb']);
});

test('例外清單內且未過期放行，其餘擋下', () => {
  const r = judge(rootAdvisories(report), [{ id: 'GHSA-aaaa', reason: '建置用', until: '2027-03-31' }], '2026-12-22');
  assert.deepEqual(r.allowed.map((a) => a.id), ['GHSA-aaaa']);
  assert.deepEqual(r.blocked.map((a) => a.id), ['GHSA-bbbb']);
});

test('例外過期就要重新評估', () => {
  const r = judge(rootAdvisories(report), [{ id: 'GHSA-aaaa', until: '2026-01-01' }, { id: 'GHSA-bbbb' }], '2026-12-22');
  assert.deepEqual(r.expired.map((a) => a.id), ['GHSA-aaaa']);
  assert.equal(r.blocked.length, 0);
});
