/**
 * ＃111-B 讓手機 AI 使用來人（Android AppFunctions）的建置旗標。
 * - 環境變數 LAIREN_APPFN=1 時（線上打包選「appFunctions」）：根 build.gradle 加 KSP 外掛、gradle.properties 寫 lairen.appFunctions=true，
 *   expo-app-functions 模組才會打包 AppFunctionService、androidx.appfunctions 與 KSP 編譯器
 * - 沒設定：什麼都不改，APK 不含手機 AI 入口（預設）
 * KSP 版本要對應專案的 Kotlin 版本（Expo 58：Kotlin 2.2.0 → KSP 2.2.0-2.0.2）。
 * 用法（app.json）："./plugins/withAppFunctions"
 */
const { withProjectBuildGradle, withGradleProperties } = require('expo/config-plugins');

const MARKER = '// @lairen/withAppFunctions';
const KSP_VERSION = '2.2.0-2.0.2';
const PROP = 'lairen.appFunctions';

const enabled = (env = process.env) => env.LAIREN_APPFN === '1';

/** 在 buildscript dependencies 加 KSP 外掛的 classpath（已加過就不動） */
function applyRootGradle(contents) {
  if (contents.includes(MARKER)) return contents;
  const re = /(buildscript\s*\{[\s\S]*?dependencies\s*\{)/;
  if (!re.test(contents)) throw new Error('withAppFunctions：找不到根 build.gradle 的 buildscript dependencies');
  return contents.replace(re, `$1\n    ${MARKER}\n    classpath('com.google.devtools.ksp:symbol-processing-gradle-plugin:${KSP_VERSION}')`);
}

function applyProps(props) {
  const rest = props.filter((p) => !(p.type === 'property' && p.key === PROP));
  return [...rest, { type: 'property', key: PROP, value: 'true' }];
}

function withAppFunctions(config) {
  if (!enabled()) return config;
  config = withProjectBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('withAppFunctions 只支援 Groovy 的根 build.gradle');
    c.modResults.contents = applyRootGradle(c.modResults.contents);
    return c;
  });
  return withGradleProperties(config, (c) => {
    c.modResults = applyProps(c.modResults);
    return c;
  });
}

module.exports = withAppFunctions;
Object.assign(module.exports, { applyRootGradle, applyProps, enabled, MARKER, KSP_VERSION, PROP });
