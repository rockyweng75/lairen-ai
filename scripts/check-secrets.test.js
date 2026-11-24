// node --test scripts/check-secrets.test.js
const test = require('node:test');
const assert = require('node:assert');
const { check } = require('./check-secrets');

test('擋下 .env、金鑰檔與 e2e 截圖', () => {
  assert.ok(check('.env', 'A=1').length);
  assert.ok(check('app/.env.local', 'A=1').length);
  assert.equal(check('app/.env.example', 'A=').length, 0);
  assert.ok(check('android/app/release.keystore', null).length);
  assert.ok(check('shots11/ua-home.png', null).length);
  assert.ok(check('e2e/r1-invite.png', null).length);
  assert.equal(check('e2e/card.png', null).length, 0);
  assert.equal(check('app/assets/icon.png', null).length, 0);
});

test('擋下內容裡的金鑰與邀請碼', () => {
  const fakeAnthropic = ['sk', 'ant', 'api03', 'abcdefghijklmnopqrstuvwxyz012345'].join('-');
  assert.ok(check('a.ts', `const k = '${fakeAnthropic}'`).length);
  assert.ok(check('a.ts', `key=${'AIza'}${'x'.repeat(35)}`).length);
  assert.ok(check('a.json', `{"private_key": "${'-----BEGIN'} PRIVATE KEY-----"}`).length);
  assert.ok(check('a.md', `${'homeinv1'}:${'A'.repeat(60)}`).length);
  assert.equal(check('a.ts', `const k = '${fakeAnthropic}' // check-secrets: allow`).length, 0);
  assert.equal(check('a.ts', "placeholder: 'sk-ant-...'").length, 0);
  assert.equal(check('node_modules/x/.env', 'A=1').length, 0);
});
