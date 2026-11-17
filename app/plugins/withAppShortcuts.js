/**
 * Android App Shortcuts（長按 App 圖示）：掃描、拍照問助手、採購清單。
 * 以靜態捷徑寫入 res/xml/shortcuts.xml，點擊時用 deeplink（homeinventory://）開對應畫面。
 * 用法（app.json）：["./plugins/withAppShortcuts", { "scheme": "homeinventory", "shortcuts": [{ "id", "label", "path" }] }]
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod, withStringsXml } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function shortcutsXml({ scheme, shortcuts }, pkg) {
  const items = shortcuts.map((s) => `  <shortcut android:shortcutId="${s.id}" android:enabled="true" android:icon="@mipmap/ic_launcher" android:shortcutShortLabel="@string/shortcut_${s.id}">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity" android:data="${esc(`${scheme}://${s.path.replace(/^\//, '')}`)}" />
  </shortcut>`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n${items}\n</shortcuts>\n`;
}

module.exports = function withAppShortcuts(config, props) {
  const pkg = config.android?.package;
  if (!pkg) throw new Error('withAppShortcuts 需要 android.package');

  config = withStringsXml(config, (c) => {
    for (const s of props.shortcuts) {
      c.modResults = AndroidConfig.Strings.setStringItem([{ $: { name: `shortcut_${s.id}`, translatable: 'false' }, _: s.label }], c.modResults);
    }
    return c;
  });

  config = withAndroidManifest(config, (c) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    activity['meta-data'] = (activity['meta-data'] ?? []).filter((m) => m.$['android:name'] !== 'android.app.shortcuts');
    activity['meta-data'].push({ $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/shortcuts' } });
    return c;
  });

  config = withDangerousMod(config, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'shortcuts.xml'), shortcutsXml(props, pkg));
    return c;
  }]);

  return config;
};

module.exports.shortcutsXml = shortcutsXml;
