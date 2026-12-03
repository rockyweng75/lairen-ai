/* eslint-disable @typescript-eslint/no-require-imports */
const plugin = require('../plugins/withReleaseSigning');
const appJson = require('../app.json');

describe('Android release 簽署 plugin', () => {
  it('app.json 已註冊', () => {
    expect(appJson.expo.plugins).toContain('./plugins/withReleaseSigning');
  });
  it('附加簽署設定，且只從環境變數讀取（不含寫死的密碼）', () => {
    const out = plugin.applyGradle('android {\n  buildTypes { release { signingConfig signingConfigs.debug } }\n}\n');
    expect(out).toContain(plugin.MARKER);
    expect(out).toContain("System.getenv('ANDROID_KEYSTORE_PASSWORD')");
    expect(out).toContain('signingConfig signingConfigs.lairenRelease');
    expect(out.indexOf('signingConfigs.debug')).toBeLessThan(out.indexOf('signingConfigs.lairenRelease'));
  });
  it('重複執行不會重複附加', () => {
    const once = plugin.applyGradle('android {}\n');
    expect(plugin.applyGradle(once)).toBe(once);
  });
  it('缺金鑰時明確失敗，不退回 debug 金鑰', () => {
    const out = plugin.applyGradle('');
    expect(out).toContain("REQUIRE_RELEASE_SIGNING') == 'true'");
    expect(out).toContain('GradleException');
  });
});
