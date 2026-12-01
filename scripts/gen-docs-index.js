#!/usr/bin/env node
// 產生 docs/INDEX.md：各文件的章節目錄與大小，讓開發時只讀需要的章節（節省 token）。
// 用法：node scripts/gen-docs-index.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = ['docs/data-model.md', 'docs/security.md', 'docs/sync-design.md', 'docs/handoff.md', 'docs/feedback.md', 'docs/progress.md'];
let out = '# 文件索引（自動產生，勿手改：node scripts/gen-docs-index.js）\n\n';
out += '開發時先看這裡，找到相關章節後只讀那一段（用章節標題搜尋），不要整份讀完。docs/archive/ 內是封存紀錄，平常不需要讀。\n';
for (const f of files) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) continue;
  const text = fs.readFileSync(p, 'utf8');
  const lines = text.split('\n');
  out += `\n## ${f}（${Math.round(Buffer.byteLength(text) / 1024)} KB，${lines.length} 行）\n\n`;
  lines.forEach((l, i) => {
    const m = /^(#{2,3}) (.+)/.exec(l);
    if (m) out += `${m[1] === '##' ? '-' : '  -'} L${i + 1} ${m[2].trim()}\n`;
  });
}
fs.writeFileSync(path.join(root, 'docs/INDEX.md'), out);
console.log('docs/INDEX.md 已更新');
