#!/usr/bin/env node
/**
 * 產生開放原始碼授權清單（#90）：
 * - app/src/data/legal/licenses.json：App 與 @home/shared 的正式相依（打包進 App，「關於 → 開放原始碼授權」）
 * - docs/legal/dependency-licenses.md：app、shared、relay 的授權盤點（著作權保留型授權另外列出）
 * App 的 postinstall 會自動產生 licenses.json（不提交進 repo，npm install／npm ci／EAS 建置時都會重新產生）；
 * 盤點報告要更新時執行 `npm run gen:licenses -w app`（帶 --report）。
 */
const fs = require('fs');
const path = require('path');
const { addBundledAssets, buildLicenseList, copyleftOf } = require('./licenses-lib');

const ROOT = path.resolve(__dirname, '../..');
const outJson = path.join(ROOT, 'app/src/data/legal/licenses.json');
let lock;
try {
  lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
} catch (e) {
  // 沒有 lockfile（例如只複製了 app 資料夾）：不讓安裝失敗，留一份空清單讓 App 能建置
  console.warn(`gen-licenses：讀不到 package-lock.json（${e.message}），授權清單留空`);
  if (!fs.existsSync(outJson)) { fs.mkdirSync(path.dirname(outJson), { recursive: true }); fs.writeFileSync(outJson, '{"packages":[],"texts":{}}\n'); }
  process.exit(0);
}
const io = {
  readDir: (p) => { try { return fs.readdirSync(path.join(ROOT, p)); } catch { return []; } },
  readFile: (p) => { try { return fs.statSync(path.join(ROOT, p)).isFile() ? fs.readFileSync(path.join(ROOT, p), 'utf8') : ''; } catch { return ''; } },
};

// 打包進 App 的部分
const app = buildLicenseList(lock, { app: 'app', shared: 'packages/shared' }, io);
addBundledAssets(app, io); // issue 223：字型等非 npm 資產
fs.mkdirSync(path.dirname(outJson), { recursive: true });
fs.writeFileSync(outJson, JSON.stringify(app) + '\n');

const missing = app.packages.filter((p) => !p.textId).length;
console.log(`App 授權清單：${app.packages.length} 個套件、${Object.keys(app.texts).length} 份全文（${missing} 個套件沒有附授權檔）`);
if (!process.argv.includes('--report')) process.exit(0);

// 三個 workspace 的盤點報告
const all = buildLicenseList(lock, { app: 'app', shared: 'packages/shared', relay: 'relay' }, { readDir: () => [], readFile: () => '' });
const count = (ws) => {
  const m = {};
  for (const p of all.packages.filter((x) => x.workspaces.includes(ws))) m[p.license] = (m[p.license] ?? 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}（${v}）`).join('、');
};
const KIND = { strong: '強著作權保留', weak: '弱著作權保留（檔案層級）' };
const cl = copyleftOf(all.packages);
const orGpl = all.packages.filter((p) => /GPL/i.test(p.license) && p.kind !== 'strong' && p.kind !== 'weak');
const md = [
  '# 相依套件授權盤點（自動產生）',
  '',
  '> 由 `npm run gen:licenses -w app` 從 package-lock.json 產生，只含正式相依（dependencies／optionalDependencies／已安裝的 peerDependencies），不含 devDependencies。請勿手動修改。',
  '',
  '## 各 workspace 授權統計',
  '',
  `- app（${all.packages.filter((p) => p.workspaces.includes('app')).length} 個套件）：${count('app')}`,
  `- @home/shared（${all.packages.filter((p) => p.workspaces.includes('shared')).length} 個套件）：${count('shared')}`,
  `- relay（${all.packages.filter((p) => p.workspaces.includes('relay')).length} 個套件）：${count('relay')}`,
  '',
  '## 著作權保留型授權',
  '',
  cl.length ? '| 套件 | 版本 | 授權 | 類型 | 使用的 workspace |\n|---|---|---|---|---|\n' + cl.map((p) => `| ${p.name} | ${p.version} | ${p.license} | ${KIND[p.kind]} | ${p.workspaces.join('、')} |`).join('\n') : '沒有。',
  '',
  orGpl.length ? '## 可選擇寬鬆授權的雙授權套件\n\n' + orGpl.map((p) => `- ${p.name} ${p.version}：${p.license}（選用非 GPL 的授權即可）`).join('\n') + '\n' : '',
].join('\n');
fs.mkdirSync(path.join(ROOT, 'docs/legal'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs/legal/dependency-licenses.md'), md);

console.log(`著作權保留型：${cl.map((p) => `${p.name}@${p.version}（${p.license}）`).join('、') || '無'}`);
