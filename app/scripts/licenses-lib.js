/**
 * 開放原始碼授權清單（#90）：從根目錄 package-lock.json 找出各 workspace 的正式相依（不含 devDependencies），
 * 讀 node_modules 裡的 LICENSE 檔，並標出著作權保留型（copyleft）授權。
 * 純函式＋可注入檔案讀取，單元測試用假的 lockfile 與檔案。
 */
const crypto = require('crypto');

/** 強著作權保留：衍生作品要用同一授權釋出（與非商業限制可能衝突） */
const STRONG = /^(A?GPL|LGPL|SSPL|OSL|EUPL|CPAL|RPL|Sleepycat)/i;
/** 弱著作權保留（檔案層級）：修改該套件的檔案要公開，連結使用通常不受影響 */
const WEAK = /^(MPL|EPL|CDDL|CPL|MS-RL|APSL|Artistic-1)/i;
const RANK = { permissive: 0, unknown: 1, weak: 2, strong: 3 };

/** 單一授權識別碼的分類 */
function classifyId(id) {
  const s = String(id ?? '').trim().replace(/^\(|\)$/g, '');
  if (!s || /^(UNLICENSED|SEE LICENSE)/i.test(s)) return 'unknown';
  if (STRONG.test(s)) return 'strong';
  if (WEAK.test(s)) return 'weak';
  if (/^(MIT|ISC|Apache|BSD|0BSD|Unlicense|CC0|CC-BY-[0-9]|BlueOak|Python|Zlib|WTFPL|BlueOak|PSF|X11|Artistic-2|Hippocratic|MIT-0)/i.test(s)) return 'permissive';
  return 'unknown';
}

/**
 * SPDX 運算式分類：OR 取最寬鬆（使用者可以選），AND 取最嚴格（全部都要遵守）。
 * 支援一層括號，例：(MIT OR Apache-2.0)、(BSD-3-Clause OR GPL-2.0)、MIT AND (CC0-1.0 OR Unlicense)。
 */
function classifyLicense(expr) {
  if (expr == null) return 'unknown';
  if (Array.isArray(expr)) return expr.length ? expr.map(classifyLicense).reduce((a, b) => (RANK[a] <= RANK[b] ? a : b)) : 'unknown';
  if (typeof expr === 'object') return classifyLicense(expr.type);
  const s = String(expr).trim();
  // 去掉包住整個運算式的括號
  if (/^\(.*\)$/.test(s) && balanced(s.slice(1, -1))) return classifyLicense(s.slice(1, -1));
  const split = (op) => splitTop(s, op);
  const ors = split('OR');
  if (ors.length > 1) return ors.map(classifyLicense).reduce((a, b) => (RANK[a] <= RANK[b] ? a : b));
  const ands = split('AND');
  if (ands.length > 1) return ands.map(classifyLicense).reduce((a, b) => (RANK[a] >= RANK[b] ? a : b));
  return classifyId(s.replace(/\+$/, '').replace(/ WITH .*/i, ''));
}

function balanced(s) {
  let d = 0;
  for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (d < 0) return false; }
  return d === 0;
}

function splitTop(s, op) {
  const parts = [];
  let d = 0, cur = '';
  const tokens = s.split(/(\s+|\(|\))/).filter((x) => x !== '');
  for (const tk of tokens) {
    if (tk === '(') d++;
    if (tk === ')') d--;
    if (d === 0 && tk.trim().toUpperCase() === op) { parts.push(cur.trim()); cur = ''; continue; }
    cur += tk;
  }
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

/** lockfile 的 license 欄位轉成字串 */
function licenseText(v) {
  if (v == null) return 'UNKNOWN';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(licenseText).join(' OR ');
  if (typeof v === 'object' && v.type) return String(v.type);
  return 'UNKNOWN';
}

/** 依 Node 的解析規則在 lockfile 路徑裡找相依：先找自己底下的 node_modules，再往上層找 */
function resolveDep(packages, fromPath, name) {
  let base = fromPath;
  for (;;) {
    const candidate = base ? `${base}/node_modules/${name}` : `node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!base) return null;
    const idx = base.lastIndexOf('/node_modules/');
    if (idx >= 0) base = base.slice(0, idx);
    else if (base.startsWith('node_modules/')) base = '';
    else base = ''; // workspace 根目錄（例：app）→ 根目錄的 node_modules
  }
}

/**
 * 從 workspace 出發收集正式相依（dependencies、optionalDependencies、已安裝的 peerDependencies）。
 * @param lock package-lock.json（lockfileVersion 2／3）
 * @param workspaces { 名稱: lockfile 路徑 }，例：{ app: 'app', shared: 'packages/shared' }
 * @returns Map<路徑, { name, version, license, path, workspaces: Set }>
 */
function collectPackages(lock, workspaces) {
  const packages = lock.packages ?? {};
  const out = new Map();
  for (const [ws, wsPath] of Object.entries(workspaces)) {
    const root = packages[wsPath];
    if (!root) throw new Error(`lockfile 找不到 workspace：${wsPath}`);
    const queue = [[wsPath, { ...root.dependencies, ...root.optionalDependencies }]];
    const seen = new Set();
    while (queue.length) {
      const [from, deps] = queue.shift();
      for (const name of Object.keys(deps ?? {})) {
        let p = resolveDep(packages, from, name);
        if (!p) continue; // 選用相依沒裝（其他平台）
        let entry = packages[p];
        // workspace 互相引用（node_modules/@home/shared → packages/shared）
        if (entry.link) { p = entry.resolved; entry = packages[p]; if (!entry) continue; }
        if (seen.has(p)) continue;
        seen.add(p);
        // 只給特定作業系統／CPU 的預編譯執行檔（例：lightningcss-darwin-arm64）是建置工具，不會打包進 App；
        // 而且只在對應平台才會安裝，略過才能讓不同電腦產生一樣的清單
        if (entry.optional && (entry.os || entry.cpu)) continue;
        const isWorkspace = !p.includes('node_modules/');
        if (!isWorkspace) {
          const name2 = entry.name ?? p.slice(p.lastIndexOf('node_modules/') + 'node_modules/'.length);
          const prev = out.get(p) ?? { name: name2, version: entry.version ?? '', license: licenseText(entry.license), path: p, workspaces: new Set() };
          prev.workspaces.add(ws);
          out.set(p, prev);
        }
        const peers = Object.fromEntries(Object.keys(entry.peerDependencies ?? {}).filter((n) => resolveDep(packages, p, n)).map((n) => [n, '*']));
        queue.push([p, { ...entry.dependencies, ...entry.optionalDependencies, ...peers }]);
      }
    }
  }
  return out;
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i;

/**
 * 產生授權清單。readDir(path) 回傳檔名陣列（沒有資料夾回 []）；readFile(path) 回傳文字。
 * 同名同版本（不同路徑）只列一次；全文以 SHA-256 去重。
 */
function buildLicenseList(lock, workspaces, { readDir, readFile }) {
  const pkgs = collectPackages(lock, workspaces);
  const byKey = new Map();
  for (const p of pkgs.values()) {
    const key = `${p.name}@${p.version}`;
    const prev = byKey.get(key);
    if (prev) { for (const w of p.workspaces) prev.workspaces.add(w); continue; }
    byKey.set(key, { ...p, workspaces: new Set(p.workspaces) });
  }
  const texts = {};
  const list = [];
  for (const p of [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
    const files = (readDir(p.path) ?? []).filter((f) => LICENSE_FILE.test(f)).sort();
    let textId = null;
    if (files.length) {
      const body = files.map((f) => String(readFile(`${p.path}/${f}`) ?? '').replace(/\r\n/g, '\n').trim()).filter(Boolean).join('\n\n');
      if (body) {
        textId = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
        texts[textId] = body;
      }
    }
    list.push({
      name: p.name,
      version: p.version,
      license: p.license,
      kind: classifyLicense(p.license),
      workspaces: [...p.workspaces].sort(),
      textId,
    });
  }
  return { packages: list, texts };
}

/** 清單裡的著作權保留型授權（PR 與報告要標出） */
function copyleftOf(list) {
  return list.filter((p) => p.kind === 'strong' || p.kind === 'weak');
}

/** 只比對名稱與版本（測試用：lockfile 改了但沒有重新產生清單） */
function signature(list) {
  return list.map((p) => `${p.name}@${p.version}:${p.license}`).sort();
}

/** 打包進 App、但不是 npm 套件的資產（issue 223 字型）；授權全文從 repo 讀 */
const BUNDLED_ASSETS = [
  { name: 'LXGW WenKai TC（霞鶩文楷 TC，常用字子集）', version: '1.330', license: 'OFL-1.1', file: 'app/assets/fonts/OFL.txt' },
];

/** 把 BUNDLED_ASSETS 加進授權清單（就地修改 list） */
function addBundledAssets(list, io) {
  for (const f of BUNDLED_ASSETS) {
    const text = io.readFile(f.file);
    const textId = text ? require('crypto').createHash('sha256').update(text).digest('hex').slice(0, 16) : null;
    if (textId) list.texts[textId] = text;
    list.packages.push({ name: f.name, version: f.version, license: f.license, kind: 'permissive', workspaces: ['app'], textId });
  }
  return list;
}

module.exports = { classifyLicense, classifyId, collectPackages, buildLicenseList, copyleftOf, signature, resolveDep, licenseText, BUNDLED_ASSETS, addBundledAssets };
