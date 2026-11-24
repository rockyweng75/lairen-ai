/* eslint-disable @typescript-eslint/no-require-imports */
const plugin = require('../plugins/withNetworkSecurity');
const appJson = require('../app.json');

describe('Android network_security_config（#57）', () => {
  it('app.json 套用 plugin，預設在 OS 層放行區網明文（自架 NAS／家中中繼；App 內 checkUrlPolicy 只允許私有網段）', () => {
    expect(appJson.expo.plugins).toContain('./plugins/withNetworkSecurity');
    expect(appJson.expo.extra.allowLanCleartext).toBe(true);
  });
  it('allowLanCleartext=false 時禁止明文、只信任系統憑證；例外只有本機', () => {
    const xml = plugin.networkSecurityConfig(false);
    expect(xml).toContain('<base-config cleartextTrafficPermitted="false">');
    expect(xml).toContain('<certificates src="system" />');
    expect(xml).not.toContain('src="user"');
    const domains = [...xml.matchAll(/<domain[^>]*>([^<]+)<\/domain>/g)].map((m: RegExpMatchArray) => m[1]);
    expect(domains).toEqual(['localhost', '127.0.0.1', '10.0.2.2']);
  });
  it('allowLanCleartext 時 OS 層放行，但仍只信任系統憑證（App 內仍檢查私有網段）', () => {
    const xml = plugin.networkSecurityConfig(true);
    expect(xml).toContain('<base-config cleartextTrafficPermitted="true">');
    expect(xml).toContain('<certificates src="system" />');
    expect(xml).not.toContain('src="user"');
  });
  it('AndroidManifest 指向設定並移除 usesCleartextTraffic', () => {
    const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication', 'android:usesCleartextTraffic': 'true' } }] } };
    const app = plugin.applyManifest(manifest).manifest.application[0].$;
    expect(app['android:networkSecurityConfig']).toBe('@xml/home_network_security');
    expect(app['android:usesCleartextTraffic']).toBeUndefined();
  });
});
