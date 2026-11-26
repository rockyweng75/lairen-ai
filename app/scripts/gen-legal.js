#!/usr/bin/env node
/**
 * 產生 App 內法律文件模組與公開網址版本（#90）：
 * - app/src/data/legal/docs.generated.ts
 * - docs/legal/terms.md、docs/legal/privacy.md（與 app/assets/legal 相同內容，供 GitHub Pages 等公開網址使用）
 * 用法：`npm run gen:legal -w app`；單元測試會比對產生結果是否最新。
 */
const fs = require('fs');
const path = require('path');
const { buildLegalModule } = require('./legal-lib');

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const files = {
  terms: read('app/assets/legal/terms.md'),
  privacy: read('app/assets/legal/privacy.md'),
  license: read('LICENSE'),
  licenseZh: read('LICENSE.zh-TW.md'),
  notice: read('NOTICE'),
};
const out = path.join(ROOT, 'app/src/data/legal/docs.generated.ts');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buildLegalModule(files));
fs.mkdirSync(path.join(ROOT, 'docs/legal'), { recursive: true });
for (const n of ['terms', 'privacy']) fs.writeFileSync(path.join(ROOT, `docs/legal/${n}.md`), files[n]);
console.log('已產生 docs.generated.ts、docs/legal/terms.md、docs/legal/privacy.md');
