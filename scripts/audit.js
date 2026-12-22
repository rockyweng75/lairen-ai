#!/usr/bin/env node
// 相依套件稽核：npm audit 有 high 以上漏洞就失敗，例外清單（scripts/audit-allow.json）裡已評估、未過期的除外
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };

/** 從 npm audit --json 找出 high 以上的根源漏洞（via 是物件的那層），回傳 { id, name, severity, url } */
function rootAdvisories(report, level = 'high') {
  const out = new Map();
  for (const v of Object.values(report.vulnerabilities || {})) {
    for (const x of v.via || []) {
      if (typeof x === 'string' || RANK[x.severity] < RANK[level]) continue;
      const id = String(x.url || '').split('/').pop() || String(x.source);
      out.set(id, { id, name: x.name, severity: x.severity, url: x.url });
    }
  }
  return [...out.values()];
}

/** 依例外清單分成 blocked（要擋）、allowed（放行）、expired（例外已過期，也要擋） */
function judge(advisories, allow, today = new Date().toISOString().slice(0, 10)) {
  const byId = new Map(allow.map((a) => [a.id, a]));
  const res = { blocked: [], allowed: [], expired: [] };
  for (const a of advisories) {
    const ok = byId.get(a.id);
    if (!ok) res.blocked.push(a);
    else if (ok.until && ok.until < today) res.expired.push({ ...a, until: ok.until });
    else res.allowed.push({ ...a, reason: ok.reason });
  }
  return res;
}

function main() {
  let raw;
  try { raw = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
  catch (e) { raw = e.stdout; } // 有漏洞時 npm audit 回傳非 0，結果仍在 stdout
  const report = JSON.parse(raw);
  const { allow } = JSON.parse(readFileSync(join(__dirname, 'audit-allow.json'), 'utf8'));
  const r = judge(rootAdvisories(report), allow);
  for (const a of r.allowed) console.log(`放行 ${a.name} ${a.id}（${a.severity}）：${a.reason}`);
  for (const a of r.expired) console.error(`例外已過期 ${a.name} ${a.id}（到期 ${a.until}）：請重新評估 ${a.url}`);
  for (const a of r.blocked) console.error(`未處理的漏洞 ${a.name} ${a.id}（${a.severity}）：${a.url}`);
  if (r.blocked.length || r.expired.length) process.exit(1);
  console.log('相依套件稽核通過');
}

if (require.main === module) main();
module.exports = { rootAdvisories, judge };
