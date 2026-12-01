/**
 * App 內法律文件（#90）：app/assets/legal/*.md（含 front matter：title、version、effective）
 * → app/src/data/legal/docs.generated.ts（打包進 App）＋ docs/legal/*.md（公開網址版本，內容相同）。
 * 程式授權畫面另外帶入根目錄 LICENSE（英文全文，不改字）、LICENSE.zh-TW.md、NOTICE。
 */

/** 解析 front matter；格式不對直接丟錯（建置時就擋下來） */
function parseFrontMatter(src, file) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(src.replace(/\r\n/g, '\n'));
  if (!m) throw new Error(`${file}：缺少 front matter`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^(\w+):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  for (const k of ['title', 'version', 'effective']) if (!meta[k]) throw new Error(`${file}：front matter 缺少 ${k}`);
  if (!/^\d+\.\d+\.\d+$/.test(meta.version)) throw new Error(`${file}：version 要是 x.y.z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.effective)) throw new Error(`${file}：effective 要是 YYYY-MM-DD`);
  // #112：選填 reconsent（同意版本低於它要重新同意；用在新增資料分享對象的次版本）
  if (meta.reconsent !== undefined) {
    if (!/^\d+\.\d+\.\d+$/.test(meta.reconsent)) throw new Error(`${file}：reconsent 要是 x.y.z`);
    const n = (v) => v.split('.').map(Number);
    const [a, b] = [n(meta.reconsent), n(meta.version)];
    if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) throw new Error(`${file}：reconsent 不能比 version 新`);
  }
  return { title: meta.title, version: meta.version, effective: meta.effective, ...(meta.reconsent ? { reconsent: meta.reconsent } : {}), body: m[2].trim() + '\n' };
}

/**
 * 產生 TypeScript 模組文字。
 * @param files { terms, privacy, license, licenseZh, notice } 原始文字
 */
function buildLegalModule(files) {
  const terms = parseFrontMatter(files.terms, 'terms.md');
  const privacy = parseFrontMatter(files.privacy, 'privacy.md');
  const docs = {
    terms,
    privacy,
    license: {
      title: '程式授權',
      version: '1.0.0',
      effective: '',
      body: files.licenseZh.replace(/\r\n/g, '\n').trim() + '\n',
      notice: files.notice.replace(/\r\n/g, '\n').trim(),
      original: files.license.replace(/\r\n/g, '\n'),
    },
  };
  return [
    '// 自動產生（app/scripts/gen-legal.js），請改 app/assets/legal/*.md 或根目錄 LICENSE*／NOTICE 後執行 `npm run gen:legal -w app`',
    '/* eslint-disable */',
    `export const LEGAL_DOCS = ${JSON.stringify(docs, null, 2)} as const;`,
    '',
  ].join('\n');
}

module.exports = { parseFrontMatter, buildLegalModule };
