/**
 * 供應商工具：產生解鎖碼簽章金鑰、簽發訂閱解鎖碼（付費開放資料平台）。私鑰只留在供應商電腦，不可提交到 repo。
 *
 *   產生金鑰：node scripts/unlock-code.js keygen
 *     → 印出公鑰（填到 app.json extra.unlockPublicKey）與私鑰（自行保存）
 *   簽發解鎖碼：UNLOCK_PRIVATE_KEY=<私鑰> node scripts/unlock-code.js sign <編號> [到期日 YYYY-MM-DD|none] [平台:功能,功能;平台:功能]
 *     例：sign sub-001 2027-12-31 tdx:rail,bus
 *     不指定平台時解鎖所有平台的所有功能。
 *
 * 需要先建置 shared：npm run build -w @home/shared
 */
const { PAID_PLATFORMS, signUnlockCode, unlockKeyPair, verifyUnlockCode } = require('@home/shared');

const [cmd, id, exp = 'none', spec] = process.argv.slice(2);

function parsePlatforms(s) {
  if (!s) return Object.fromEntries(Object.values(PAID_PLATFORMS).map((p) => [p.id, Object.keys(p.features)]));
  const out = {};
  for (const part of s.split(';')) {
    const [platform, list] = part.split(':');
    if (!PAID_PLATFORMS[platform]) throw new Error(`不認得的平台：${platform}（可用：${Object.keys(PAID_PLATFORMS).join('、')}）`);
    const features = list ? list.split(',') : Object.keys(PAID_PLATFORMS[platform].features);
    const bad = features.filter((f) => !(f in PAID_PLATFORMS[platform].features));
    if (bad.length) throw new Error(`${platform} 沒有這些功能：${bad.join('、')}`);
    out[platform] = features;
  }
  return out;
}

if (cmd === 'keygen') {
  const kp = unlockKeyPair();
  console.log(`公鑰（app.json extra.unlockPublicKey）：${kp.publicKey}`);
  console.log(`私鑰（自行保存，不要提交）：${kp.privateKey}`);
} else if (cmd === 'sign' && id) {
  const priv = process.env.UNLOCK_PRIVATE_KEY;
  if (!priv) { console.error('請設定環境變數 UNLOCK_PRIVATE_KEY'); process.exit(1); }
  const payload = { v: 2, id, plan: 'opendata', platforms: parsePlatforms(spec), exp: exp === 'none' ? null : exp };
  const code = signUnlockCode(payload, priv);
  const pub = require('../app.json').expo.extra.unlockPublicKey;
  const check = verifyUnlockCode(code, pub, new Date().toISOString().slice(0, 10));
  console.log(code);
  if (!check.ok) console.error(`注意：這組碼無法用 app.json 的公鑰驗證（${check.reason}），請確認私鑰與公鑰是同一組`);
} else {
  console.log('用法：node scripts/unlock-code.js keygen | sign <編號> [到期日|none] [平台:功能,功能]');
}
