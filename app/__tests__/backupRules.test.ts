/* eslint-disable @typescript-eslint/no-require-imports */
const plugin = require('../plugins/withBackupRules');
const appJson = require('../app.json');

describe('Android 備份排除（#56）', () => {
  it('app.json 關閉備份並套用排除規則；SecureStore 不另外設定備份規則', () => {
    expect(appJson.expo.android.allowBackup).toBe(false);
    expect(appJson.expo.plugins).toContain('./plugins/withBackupRules');
    expect(appJson.expo.plugins).toContainEqual(['expo-secure-store', { configureAndroidBackup: false }]);
  });

  it('雲端備份與裝置對裝置轉移都排除資料庫、SharedPreferences（SecureStore）與檔案', () => {
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = plugin.EXTRACTION_RULES.split(`<${section}>`)[1].split(`</${section}>`)[0];
      for (const d of ['root', 'file', 'database', 'sharedpref', 'device_database', 'device_sharedpref']) expect(body).toContain(`<exclude domain="${d}" path="." />`);
      expect(body).not.toContain('<include');
    }
    for (const d of ['database', 'sharedpref', 'file']) expect(plugin.BACKUP_RULES).toContain(`<exclude domain="${d}" path="." />`);
  });

  it('AndroidManifest：allowBackup=false 並指向排除規則', () => {
    const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true' } }] } };
    const app = plugin.applyManifest(manifest).manifest.application[0].$;
    expect(app['android:allowBackup']).toBe('false');
    expect(app['android:dataExtractionRules']).toBe('@xml/home_data_extraction_rules');
    expect(app['android:fullBackupContent']).toBe('@xml/home_backup_rules');
  });
});
