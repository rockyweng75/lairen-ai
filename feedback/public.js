// 產生公開 JSON（#55）：許願與票數、回報狀態、集資進度。
// GitHub Actions（.github/workflows/support-public.yml）每天執行，發布到 GitHub Pages；App 最多一天讀一次。
// 用法：GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo node feedback/public.js --out _site/public.json
// 只輸出 issue 編號、標題、票數、狀態、建立日期與版本，不含 issue 內文、留言或任何人的帳號。
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const VOTES_RE = /<!--\s*lairen-votes:\s*(\d{1,6})\s*-->/;
const labelsOf = (issue) => (issue.labels || []).map((l) => (typeof l === 'string' ? l : l && l.name)).filter(Boolean);

/** 許願狀態：關閉（完成）→ done、關閉（不處理）→ declined；標籤「已排入」→ planned、「評估中」→ evaluating */
function wishState(issue) {
  const labels = labelsOf(issue);
  if (issue.state === 'closed') return issue.state_reason === 'not_planned' ? 'declined' : 'done';
  if (labels.includes('已排入')) return 'planned';
  if (labels.includes('評估中')) return 'evaluating';
  return 'wish';
}

/** 回報狀態：開著 → open；關閉（完成）→ fixed（版本取里程碑名稱）；關閉（不處理）→ closed */
function bugState(issue) {
  if (issue.state === 'open') return { state: 'open' };
  if (issue.state_reason === 'not_planned') return { state: 'closed' };
  const version = issue.milestone && typeof issue.milestone.title === 'string' ? issue.milestone.title.slice(0, 20) : null;
  return version ? { state: 'fixed', version } : { state: 'fixed' };
}

/** 集資進度：只收 relay／platforms／features，raised 不小於 0、target 大於 0 */
function cleanGoals(goals) {
  const out = {};
  for (const id of ['relay', 'platforms', 'features']) {
    const g = goals && goals[id];
    if (!g) continue;
    const raised = Number(g.raised);
    const target = Number(g.target);
    if (Number.isFinite(raised) && raised >= 0 && Number.isFinite(target) && target > 0) out[id] = { raised: Math.floor(raised), target: Math.floor(target) };
  }
  return out;
}

function buildPublic({ issues, goals, now }) {
  const wishes = [];
  const status = {};
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const labels = labelsOf(issue);
    if (labels.includes('wish')) {
      const m = VOTES_RE.exec(issue.body || '');
      wishes.push({
        issue: issue.number,
        title: String(issue.title || '').replace(/^\s*\[許願\]\s*/, '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80),
        votes: m ? Number(m[1]) : 0,
        state: wishState(issue),
        createdAt: issue.created_at,
      });
    } else if (labels.includes('bug')) {
      status[String(issue.number)] = bugState(issue);
    }
  }
  wishes.sort((a, b) => b.votes - a.votes || b.issue - a.issue);
  return { v: 1, updatedAt: new Date(now).toISOString(), wishes: wishes.slice(0, 200), goals: cleanGoals(goals), issues: status };
}

/** 讀 repo 的 issue（含已關閉），每頁 100 筆，最多 20 頁；只取有 wish 或 bug 標籤的 */
async function fetchIssues({ repo, token, fetchImpl = fetch }) {
  const out = [];
  for (const label of ['wish', 'bug']) {
    for (let page = 1; page <= 20; page++) {
      const url = `https://api.github.com/repos/${repo}/issues?state=all&labels=${encodeURIComponent(label)}&per_page=100&page=${page}`;
      const res = await fetchImpl(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'lairen-public-json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      const list = await res.json();
      out.push(...list);
      if (list.length < 100) break;
    }
  }
  const seen = new Set();
  return out.filter((i) => (seen.has(i.number) ? false : (seen.add(i.number), true)));
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 ? argv[outIdx + 1] : '_site/public.json';
  const repo = env.GITHUB_REPOSITORY || 'rockyweng75/lairen-ai';
  const goalsPath = path.join(__dirname, 'goals.json');
  const goals = fs.existsSync(goalsPath) ? JSON.parse(fs.readFileSync(goalsPath, 'utf8')) : {};
  const issues = await fetchIssues({ repo, token: env.GITHUB_TOKEN });
  const json = buildPublic({ issues, goals, now: Date.now() });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(json));
  console.log(`已產生 ${out}：許願 ${json.wishes.length} 筆、回報 ${Object.keys(json.issues).length} 筆`);
}

module.exports = { buildPublic, fetchIssues, wishState, bugState, cleanGoals, VOTES_RE };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
