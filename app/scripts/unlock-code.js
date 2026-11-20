/**
 * 供應商工具：產生解鎖碼簽章金鑰、簽發 TDX 車班解鎖碼。私鑰只留在供應商電腦，不可提交到 repo。
 *
 *   產生金鑰：node scripts/unlock-code.js keygen
 *     → 印出公鑰（填到 app.json extra.unlockPublicKey）與私鑰（自行保存）
 *   簽發解鎖碼：UNLOCK_PRIVATE_KEY=<私鑰> node scripts/unlock-code.js sign <編號> [到期日 YYYY-MM-DD|none] [rail,bus]
 *
 * 需要先建置 shared：npm run build -w @home/shared
 */
const { signUnlockCode, unlockKeyPair, verifyUnlockCode } = require('@home/shared');

const [cmd, id, exp = 'none', features = 'rail,bus'] = process.argv.slice(2);
if (cmd === 'keygen') {
  const kp = unlockKeyPair();
  console.log(`公鑰（app.json extra.unlockPublicKey）：${kp.publicKey}`);
  console.log(`私鑰（自行保存，不要提交）：${kp.privateKey}`);
} else if (cmd === 'sign' && id) {
  const priv = process.env.UNLOCK_PRIVATE_KEY;
  if (!priv) { console.error('請設定環境變數 UNLOCK_PRIVATE_KEY'); process.exit(1); }
  const payload = { v: 1, id, plan: 'tdx', features: features.split(','), exp: exp === 'none' ? null : exp };
  const code = signUnlockCode(payload, priv);
  const pub = require('../app.json').expo.extra.unlockPublicKey;
  const check = verifyUnlockCode(code, pub, new Date().toISOString().slice(0, 10));
  console.log(code);
  if (!check.ok) console.error(`注意：這組碼無法用 app.json 的公鑰驗證（${check.reason}），請確認私鑰與公鑰是同一組`);
} else {
  console.log('用法：node scripts/unlock-code.js keygen | sign <編號> [到期日|none] [rail,bus]');
}
