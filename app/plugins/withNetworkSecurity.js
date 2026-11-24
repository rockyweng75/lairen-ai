/**
 * Android network_security_config（#57）：預設禁止明文 HTTP、只信任系統憑證。
 * - 例外：localhost、127.0.0.1、10.0.2.2（模擬器連電腦）
 * - Android 的設定只能列網域或單一 IP，不能寫網段，也不能在執行時開關；
 *   要用 http:// 的區網中繼或 LM Studio，在 app.json 設 extra.allowLanCleartext: true 重新打包，
 *   App 內仍只接受私有網段（@home/shared checkUrlPolicy）並由使用者確認。
 * 用法（app.json）："./plugins/withNetworkSecurity"
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '10.0.2.2'];

function networkSecurityConfig(allowLanCleartext) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- #57：預設禁止明文；${allowLanCleartext ? 'extra.allowLanCleartext=true：OS 層放行明文，App 內只接受私有網段並需使用者確認' : '要用 http:// 區網服務請在 app.json 設 extra.allowLanCleartext 重新打包'} -->
<network-security-config>
  <base-config cleartextTrafficPermitted="${allowLanCleartext ? 'true' : 'false'}">
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="true">
${LOCAL_HOSTS.map((h) => `    <domain includeSubdomains="false">${h}</domain>`).join('\n')}
  </domain-config>
</network-security-config>
`;
}

function applyManifest(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.$['android:networkSecurityConfig'] = '@xml/home_network_security';
  // usesCleartextTraffic 會被 network_security_config 取代；移除以免混淆
  delete app.$['android:usesCleartextTraffic'];
  return manifest;
}

function withNetworkSecurity(config) {
  const allow = config.extra?.allowLanCleartext === true;
  config = withAndroidManifest(config, (c) => {
    c.modResults = applyManifest(c.modResults);
    return c;
  });
  config = withDangerousMod(config, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'home_network_security.xml'), networkSecurityConfig(allow));
    return c;
  }]);
  return config;
}

module.exports = withNetworkSecurity;
module.exports.networkSecurityConfig = networkSecurityConfig;
module.exports.applyManifest = applyManifest;
