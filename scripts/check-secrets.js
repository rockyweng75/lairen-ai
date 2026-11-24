#!/usr/bin/env node
/**
 * 提交前檢查（#58）：避免把 .env、金鑰檔、API 金鑰、e2e 截圖提交進 repo。
 *   node scripts/check-secrets.js            檢查暫存區（pre-commit 用）
 *   node scripts/check-secrets.js --all      檢查所有已追蹤的檔案（CI 用）
 *   node scripts/check-secrets.js 檔案…      檢查指定檔案
 * 確定不是機密（例：測試用的假金鑰）時，在該行加上 `check-secrets: allow`。
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/** 不可提交的檔名 */
const BAD_NAMES = [
  { re: /(^|\/)\.env(\.[^/]*)?$/, why: '環境變數檔（.env）', allow: /\.env\.example$/ },
  { re: /\.(jks|keystore|p8|p12|pfx|pem|key|mobileprovision)$/i, why: '金鑰或簽署檔' },
  { re: /(^|\/)(google-services\.json|GoogleService-Info\.plist)$/, why: 'Firebase／Google 設定檔' },
  { re: /(service[-_]?account|credentials)[^/]*\.json$/i, why: '服務帳號金鑰' },
  { re: /(^|\/)(shots[^/]*|screenshots?)\/.*\.(png|jpe?g|webp)$/i, why: 'e2e 截圖' },
  { re: /^e2e\/.*\.(png|jpe?g|webp)$/i, why: 'e2e 截圖', allow: /^e2e\/(card|fixtures\/.*)\.(png|jpe?g)$/ },
];

/** 內容樣式（只檢查文字檔） */
const BAD_CONTENT = [
  { re: /-----BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/, why: '私鑰（PEM）' },
  { re: /"private_key"\s*:\s*"-----BEGIN/, why: '服務帳號私鑰' },
  { re: /\bsk-ant-(api|admin)\d{2}-[A-Za-z0-9_-]{20,}/, why: 'Anthropic API 金鑰' },
  { re: /\bsk-(proj-)?[A-Za-z0-9]{32,}\b/, why: 'OpenAI 類 API 金鑰' },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/, why: 'Google API 金鑰' },
  { re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/, why: 'GitHub 權杖' },
  { re: /\bAKIA[0-9A-Z]{16}\b/, why: 'AWS 存取金鑰' },
  { re: /\bxox[abpr]-[A-Za-z0-9-]{10,}/, why: 'Slack 權杖' },
  { re: /\bya29\.[A-Za-z0-9_-]{20,}/, why: 'Google OAuth 存取權杖' },
  { re: /homeinv1:[A-Za-z0-9_-]{40,}/, why: '家庭邀請碼（含家庭金鑰）' },
];

const BINARY = /\.(png|jpe?g|gif|webp|ico|ttf|otf|woff2?|zip|gz|jar|aar|so|apk|aab|mp4|mp3|pdf|wasm|db|sqlite)$/i;
const SKIP = /(^|\/)(node_modules|dist|\.expo|build)\/|package-lock\.json$/;

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
}

function files() {
  const args = process.argv.slice(2);
  if (args[0] === '--all') return { list: git(['ls-files', '-z']), staged: false };
  if (args.length) return { list: args.map((f) => path.relative(ROOT, path.resolve(f))), staged: false };
  return { list: git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']), staged: true };
}

function read(file, staged) {
  try {
    return staged ? execFileSync('git', ['show', `:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }) : fs.readFileSync(path.join(ROOT, file), 'utf8');
  } catch {
    return null;
  }
}

/** 檢查單一檔案；回傳問題清單（供測試使用） */
function check(file, content) {
  const out = [];
  if (SKIP.test(file)) return out;
  for (const r of BAD_NAMES) if (r.re.test(file) && !(r.allow && r.allow.test(file))) out.push(`${file}：${r.why}`);
  if (content == null || BINARY.test(file)) return out;
  content.split('\n').forEach((line, i) => {
    if (line.includes('check-secrets: allow')) return;
    for (const r of BAD_CONTENT) if (r.re.test(line)) out.push(`${file}:${i + 1}：疑似${r.why}`);
  });
  return out;
}

if (require.main === module) {
  const { list, staged } = files();
  const problems = list.flatMap((f) => check(f, BINARY.test(f) ? null : read(f, staged)));
  if (problems.length) {
    console.error('不能提交下列內容（機密請改放裝置或環境變數；截圖放在 repo 外）：');
    for (const p of problems) console.error(`  - ${p}`);
    console.error('若確定不是機密，在該行加上「check-secrets: allow」。');
    process.exit(1);
  }
  console.log(`check-secrets：檢查 ${list.length} 個檔案，沒有發現機密`);
}

module.exports = { check };
