/**
 * Android release 簽署（CI 線上打包用）：在 app/build.gradle 末尾附加簽署設定。
 * - 讀環境變數：ANDROID_KEYSTORE_PATH、ANDROID_KEYSTORE_PASSWORD、ANDROID_KEY_ALIAS、ANDROID_KEY_PASSWORD
 * - 四個都有 → release buildType 用該金鑰簽署（會取代範本或手動設定的 signingConfig）
 * - 都沒有 → 不動原本行為（本機打包不受影響）
 * - 只有部分，或 REQUIRE_RELEASE_SIGNING=true 但沒有金鑰 → 建置明確失敗，不會默默用 debug 金鑰簽 release
 * 金鑰與密碼只在建置時從環境變數讀取，不會寫進產生的檔案。
 * 用法（app.json）："./plugins/withReleaseSigning"
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// @lairen/withReleaseSigning';

const GRADLE_BLOCK = `
${MARKER}
def lairenKeystorePath = System.getenv('ANDROID_KEYSTORE_PATH')
def lairenSigningVars = ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']
def lairenMissing = lairenSigningVars.findAll { !System.getenv(it) }
if (lairenMissing.size() == lairenSigningVars.size()) {
  if (System.getenv('REQUIRE_RELEASE_SIGNING') == 'true') {
    throw new GradleException('要求 release 簽署，但沒有提供金鑰：請設定 ' + lairenSigningVars.join('、'))
  }
  // 沒有環境變數：維持原本行為（本機打包）
} else if (!lairenMissing.isEmpty()) {
  throw new GradleException('release 簽署環境變數不完整，缺少：' + lairenMissing.join('、'))
} else {
  if (!file(lairenKeystorePath).exists()) {
    throw new GradleException('找不到 keystore 檔：' + lairenKeystorePath)
  }
  android {
    signingConfigs {
      lairenRelease {
        storeFile file(lairenKeystorePath)
        storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
        keyAlias System.getenv('ANDROID_KEY_ALIAS')
        keyPassword System.getenv('ANDROID_KEY_PASSWORD')
      }
    }
    buildTypes {
      release {
        signingConfig signingConfigs.lairenRelease
      }
    }
  }
}
`;

function applyGradle(contents) {
  if (contents.includes(MARKER)) return contents;
  return contents.replace(/\s*$/, '\n') + GRADLE_BLOCK;
}

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning 只支援 Groovy 的 app/build.gradle');
    }
    c.modResults.contents = applyGradle(c.modResults.contents);
    return c;
  });
}

module.exports = withReleaseSigning;
module.exports.applyGradle = applyGradle;
module.exports.MARKER = MARKER;
