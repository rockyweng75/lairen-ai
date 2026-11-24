/**
 * Android network_security_config（#57）：預設禁止明文 HTTP、只信任系統憑證。
 * - 例外：localhost、127.0.0.1、10.0.2.2（模擬器連電腦）
 * - Android 的設定只能列網域或單一 IP，不能寫網段，也不能在執行時開關；
 *   為了自架 NAS／家中中繼（http://192.168.x.x），app.json extra.allowLanCleartext 預設 true（擁有者決定，PR #78）：
 *   OS 層放行明文，App 內由 @home/shared checkUrlPolicy 強制 http:// 只限私有網段並在連線前提示，公網一律 HTTPS。
 *   設 false 重新打包可在 OS 層完全禁止明文（例外只剩本機）。
 * 用法（app.json）："./plugins/withNetworkSecurity"
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '10.0.2.2'];

function networkSecurityConfig(allowLanCleartext) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- #57：${allowLanCleartext ? 'extra.allowLanCleartext=true（預設）：OS 層放行明文，App 內只接受私有網段的 http:// 並在連線前提示，公網一律 HTTPS' : 'extra.allowLanCleartext=false：OS 層禁止明文，例外只有本機'} -->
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
  // 沒設定時視為 true（預設放行區網，App 內再擋公網 http）
  const allow = config.extra?.allowLanCleartext !== false;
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
