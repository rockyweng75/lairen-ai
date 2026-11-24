/**
 * 關閉 Android 備份並排除所有資料（#56）。
 * - allowBackup=false：關閉 Google 雲端自動備份與 adb backup
 * - dataExtractionRules（Android 12+）：裝置對裝置轉移不受 allowBackup 控制，另外排除全部網域
 * - fullBackupContent（Android 11 以下）：同樣排除全部網域
 * 本機資料庫（home-cache.db、home-ops.db）、SecureStore 的加密金鑰都不會被帶走；換手機改用 App 內「加密匯出家庭金鑰」。
 * 用法（app.json）："./plugins/withBackupRules"
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const excludes = (indent) => DOMAINS.map((d) => `${indent}<exclude domain="${d}" path="." />`).join('\n');

const BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- #56：不備份任何資料（Android 11 以下） -->
<full-backup-content>
${excludes('  ')}
</full-backup-content>
`;

const EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- #56：雲端備份與裝置對裝置轉移都不帶走任何資料（Android 12 以上） -->
<data-extraction-rules>
  <cloud-backup>
${excludes('    ')}
  </cloud-backup>
  <device-transfer>
${excludes('    ')}
  </device-transfer>
</data-extraction-rules>
`;

function applyManifest(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.$['android:allowBackup'] = 'false';
  app.$['android:fullBackupContent'] = '@xml/home_backup_rules';
  app.$['android:dataExtractionRules'] = '@xml/home_data_extraction_rules';
  return manifest;
}

function withBackupRules(config) {
  config = withAndroidManifest(config, (c) => {
    c.modResults = applyManifest(c.modResults);
    return c;
  });
  config = withDangerousMod(config, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'home_backup_rules.xml'), BACKUP_RULES);
    fs.writeFileSync(path.join(dir, 'home_data_extraction_rules.xml'), EXTRACTION_RULES);
    return c;
  }]);
  return config;
}

module.exports = withBackupRules;
module.exports.BACKUP_RULES = BACKUP_RULES;
module.exports.EXTRACTION_RULES = EXTRACTION_RULES;
module.exports.applyManifest = applyManifest;
