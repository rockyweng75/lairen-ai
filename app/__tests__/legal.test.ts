import fs from 'fs';
import path from 'path';
import { LEGAL_CONSENT_KEY, acceptConsent } from '@home/shared';

const mockStore = new Map<string, unknown>();
jest.mock('../src/data/persist', () => ({
  persist: {
    read: async (k: string) => (mockStore.has(k) ? JSON.parse(JSON.stringify(mockStore.get(k))) : null),
    write: async (k: string, v: unknown) => { mockStore.set(k, v); },
  },
}));

// eslint-disable-next-line import/first
import { CONSENT_FREE_AREAS, CURRENT_CONSENT, consentRedirect, consentView, dataSourceLicenses, legalDoc, LICENSE_PACKAGES, licenseTextOf, loadConsent, resetConsentState, saveConsent, searchLicenses } from '../src/data/legal';
// eslint-disable-next-line import/first
import { parseMarkdown } from '../src/features/LegalMarkdown';

const ROOT = path.resolve(__dirname, '../..');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildLegalModule, parseFrontMatter } = require('../scripts/legal-lib');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addBundledAssets, buildLicenseList, classifyLicense, copyleftOf, signature } = require('../scripts/licenses-lib');

beforeEach(() => { mockStore.clear(); resetConsentState(); });

describe('使用聲明（#90）', () => {
  it('未同意不能進首次設定、加入家庭或任何模組：一律導到 /consent', () => {
    for (const area of ['onboarding', '(tabs)', 'ledger', 'household', undefined]) expect(consentRedirect(true, area)).toBe('/consent');
  });

  it('未同意時可以看使用聲明、文件全文與回報問題', () => {
    for (const area of CONSENT_FREE_AREAS) expect(consentRedirect(true, area)).toBeNull();
    expect(CONSENT_FREE_AREAS).toEqual(['consent', 'legal', 'feedback']);
  });

  it('同意後不再攔截', () => {
    expect(consentRedirect(false, 'onboarding')).toBeNull();
  });

  it('同意紀錄只存在裝置（persist legal.consent），重開 App 讀回後不再提示', async () => {
    await loadConsent();
    expect(consentView().needed).toBe(true);
    expect(consentView().updated).toBe(false);
    const r = acceptConsent(true, CURRENT_CONSENT, new Date('2026-11-26T08:00:00Z'))!;
    await saveConsent(r);
    expect(mockStore.get(LEGAL_CONSENT_KEY)).toEqual({ terms: CURRENT_CONSENT.terms, privacy: CURRENT_CONSENT.privacy, at: '2026-11-26T08:00:00.000Z' });
    resetConsentState();
    await loadConsent();
    expect(consentView().needed).toBe(false);
  });

  it('文件主版本更新 → 下次開啟重新提示（標示「已更新」與哪份文件）；小修正不提示', async () => {
    mockStore.set(LEGAL_CONSENT_KEY, { terms: '1.0.0', privacy: '1.0.0', at: '2026-01-01T00:00:00.000Z' });
    await loadConsent();
    const s = { loaded: true as const, record: mockStore.get(LEGAL_CONSENT_KEY) as never };
    expect(consentView(s, { terms: '1.3.2', privacy: '1.0.1' }).needed).toBe(false);
    const v = consentView(s, { terms: '2.0.0', privacy: '1.0.0' });
    expect(v).toMatchObject({ needed: true, updated: true, docs: ['terms'] });
  });

  it('issue 112：1.2.0 新增資料分享對象（親友圈、家人共用金鑰）→ 同意過 1.1.0 的使用者要重新同意兩份', async () => {
    // issue 106：隱私權政策 1.2.1 補「通訊錄資料」、1.2.2 補「同步到手機月曆」（#80）、1.2.3 補安全等級與裝置身分金鑰（#59）、1.2.4 補帶寵物出門（#147）、1.2.5 補支持開發與許願板（#55）、1.2.6 補讓手機 AI 使用來人（#111）、1.2.7 補寵物配件顏色與擺放位置、中繼拒絕格式錯誤請求、1.2.8 補中繼權杖證明與移除裝置公鑰保留（issue 253）、1.2.9 補家庭訊息與電子寵物上鎖、1.2.10 補背景散步與 Health Connect（issue 284）、1.2.11 補手機設定小幫手與兩個特殊權限（＃289）、念給我聽與放大鏡（＃291）、手機安全檢查（＃292）、1.2.12 手機 AI 存取紀錄改記「手機 AI」（＃111-B）；服務條款 1.2.1 移除國道路況與匯率金價來源，小版號不觸發重新同意
    expect(CURRENT_CONSENT).toMatchObject({ terms: '1.2.1', privacy: '1.2.12', reconsent: { terms: '1.2.0', privacy: '1.2.0' } });
    const s = { loaded: true as const, record: { terms: '1.1.0', privacy: '1.1.0', at: '2026-11-26T00:00:00.000Z' } };
    expect(consentView(s)).toMatchObject({ needed: true, updated: true, docs: ['terms', 'privacy'] });
    expect(consentView({ loaded: true, record: { terms: '1.2.0', privacy: '1.2.0', at: '2026-11-28T00:00:00.000Z' } }).needed).toBe(false);
    for (const d of ['terms', 'privacy'] as const) {
      expect(legalDoc(d).body).toContain('親友圈');
    }
    expect(legalDoc('terms').body).toMatch(/開發者不是當事人/);
    expect(legalDoc('privacy').body).toMatch(/App 內 PIN/);
    expect(legalDoc('privacy').body).toMatch(/家人共用金鑰/);
  });

  it('讀不到同意紀錄（壞掉）當作沒同意', async () => {
    mockStore.set(LEGAL_CONSENT_KEY, { terms: 'x' });
    await loadConsent();
    expect(consentView().needed).toBe(true);
  });

  it('同意紀錄不寫變更紀錄：mutations 沒有相關實體，也不是機密鍵名', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/data/mutations.ts'), 'utf8');
    expect(src).not.toMatch(/consent/i);
  });
});

describe('法律文件', () => {
  it('front matter：版本號與生效日期', () => {
    for (const n of ['terms', 'privacy']) {
      const d = parseFrontMatter(fs.readFileSync(path.join(ROOT, `app/assets/legal/${n}.md`), 'utf8'), n);
      expect(d.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(d.effective).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(() => parseFrontMatter('# 沒有 front matter', 'x')).toThrow('front matter');
    expect(() => parseFrontMatter('---\ntitle: a\nversion: 1\neffective: 2026-01-01\n---\nx', 'x')).toThrow('x.y.z');
  });

  it('產生的模組與公開網址版本是最新的（改了 md 要執行 npm run gen:legal -w app）', () => {
    const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
    const files = { terms: read('app/assets/legal/terms.md'), privacy: read('app/assets/legal/privacy.md'), license: read('LICENSE'), licenseZh: read('LICENSE.zh-TW.md'), notice: read('NOTICE') };
    expect(read('app/src/data/legal/docs.generated.ts')).toBe(buildLegalModule(files));
    expect(read('docs/legal/terms.md')).toBe(files.terms);
    expect(read('docs/legal/privacy.md')).toBe(files.privacy);
  });

  it('LICENSE 是 PolyForm Noncommercial 1.0.0 英文全文', () => {
    const lic = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
    expect(lic.startsWith('# PolyForm Noncommercial License 1.0.0')).toBe(true);
    for (const h of ['## Acceptance', '## Noncommercial Purposes', '## Patent Defense', '## Violations', '## No Liability', '## Definitions']) expect(lic).toContain(h);
    expect(fs.readFileSync(path.join(ROOT, 'LICENSE.zh-TW.md'), 'utf8')).toContain('以英文版');
    for (const p of ['package.json', 'app/package.json', 'packages/shared/package.json', 'relay/package.json']) {
      const j = JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
      expect(j.license).toBe('PolyForm-Noncommercial-1.0.0');
      expect(j.private).toBe(true);
    }
  });

  it('隱私權政策列出程式實際會連線的第三方', () => {
    const privacy = fs.readFileSync(path.join(ROOT, 'app/assets/legal/privacy.md'), 'utf8');
    for (const w of ['Google 雲端硬碟', '自架同步中繼', 'Open-Meteo', '中央氣象署', 'TDX', '中油', '財政部', '人事行政總處', 'Google Gemini', 'Anthropic Claude', 'OpenAI', 'Apps Script', '相機', '通知', '麥克風', '生物辨識', '768', '200 個']) expect(privacy).toContain(w);
  });

  it('簡易 Markdown：標題、條列、表格、跳過 HTML 註解、英文換行合併成空格', () => {
    const b = parseMarkdown('# 標題\n<!-- 待辦 -->\n\n- 一\n- 二\n\n| 權限 | 用途 |\n|---|---|\n| 相機 | 掃描 |\n\nThe licensor grants\nyou a license.\n中文\n接著');
    expect(b).toEqual([
      { type: 'h', level: 1, text: '標題' },
      { type: 'li', text: '一' },
      { type: 'li', text: '二' },
      { type: 'table', head: ['權限', '用途'], rows: [['相機', '掃描']] },
      { type: 'p', text: 'The licensor grants you a license.中文接著' },
    ]);
  });
});

describe('開放原始碼授權清單', () => {
  it('著作權保留型授權分類：GPL／AGPL／LGPL 為強、MPL 為弱；OR 取寬鬆、AND 取嚴格', () => {
    expect(classifyLicense('MIT')).toBe('permissive');
    expect(classifyLicense('GPL-3.0-only')).toBe('strong');
    expect(classifyLicense('AGPL-3.0')).toBe('strong');
    expect(classifyLicense('LGPL-2.1-or-later')).toBe('strong');
    expect(classifyLicense('MPL-2.0')).toBe('weak');
    expect(classifyLicense('(BSD-3-Clause OR GPL-2.0)')).toBe('permissive');
    expect(classifyLicense('MIT AND GPL-2.0')).toBe('strong');
    expect(classifyLicense('MIT AND (CC0-1.0 OR LGPL-3.0)')).toBe('permissive');
    expect(classifyLicense('(MPL-2.0 OR GPL-3.0)')).toBe('weak');
    expect(classifyLicense({ type: 'GPL-2.0' })).toBe('strong');
    expect(classifyLicense(undefined)).toBe('unknown');
    expect(classifyLicense('SEE LICENSE IN LICENSE')).toBe('unknown');
  });

  it('從 lockfile 產生：只收正式相依、依 Node 規則解析巢狀版本、略過平台專用執行檔、讀授權檔並去重', () => {
    const lock = {
      packages: {
        '': { name: 'root' },
        app: { name: 'app', dependencies: { a: '^1', '@home/shared': '*' }, devDependencies: { jest: '*' } },
        'packages/shared': { name: '@home/shared', dependencies: { b: '^1' } },
        'node_modules/@home/shared': { resolved: 'packages/shared', link: true },
        'node_modules/a': { version: '1.0.0', license: 'MIT', dependencies: { c: '^2' }, optionalDependencies: { 'a-darwin': '1' } },
        'node_modules/a-darwin': { version: '1.0.0', license: 'MIT', optional: true, os: ['darwin'] },
        'node_modules/b': { version: '1.2.0', license: 'GPL-3.0', dependencies: { c: '^1' } },
        'node_modules/b/node_modules/c': { version: '1.0.0', license: 'LGPL-2.1' },
        'node_modules/c': { version: '2.0.0', license: '(MIT OR Apache-2.0)' },
        'node_modules/jest': { version: '30.0.0', license: 'MIT', dev: true },
      },
    };
    const files: Record<string, string[]> = { 'node_modules/a': ['LICENSE', 'index.js'], 'node_modules/c': ['license.md'], 'node_modules/b': ['COPYING'] };
    const text: Record<string, string> = { 'node_modules/a/LICENSE': 'MIT License\nCopyright', 'node_modules/c/license.md': 'MIT License\nCopyright', 'node_modules/b/COPYING': 'GNU GPL' };
    const r = buildLicenseList(lock, { app: 'app', shared: 'packages/shared' }, { readDir: (p: string) => files[p] ?? [], readFile: (p: string) => text[p] ?? '' });
    expect(r.packages.map((p: { name: string; version: string }) => `${p.name}@${p.version}`)).toEqual(['a@1.0.0', 'b@1.2.0', 'c@1.0.0', 'c@2.0.0']);
    const a = r.packages[0];
    expect(a.workspaces).toEqual(['app']);
    expect(r.packages[1].workspaces).toEqual(['app', 'shared']);
    // a 與 c@2 的授權全文相同 → 只存一份
    expect(Object.keys(r.texts)).toHaveLength(2);
    expect(r.packages[3].textId).toBe(a.textId);
    expect(r.packages[2].textId).toBeNull();
    expect(copyleftOf(r.packages).map((p: { name: string; license: string }) => `${p.name}:${p.license}`)).toEqual(['b:GPL-3.0', 'c:LGPL-2.1']);
  });

  it('App 內清單與 package-lock.json 一致（lockfile 改了要執行 npm run gen:licenses -w app）', () => {
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
    const fresh = addBundledAssets(buildLicenseList(lock, { app: 'app', shared: 'packages/shared' }, { readDir: () => [], readFile: () => '' }), { readFile: () => '' });
    expect(signature(LICENSE_PACKAGES)).toEqual(signature(fresh.packages));
    expect(LICENSE_PACKAGES.find((p) => p.name === 'react')).toBeTruthy();
    expect(licenseTextOf(LICENSE_PACKAGES.find((p) => p.name === 'react')!)).toMatch(/MIT License/);
  });

  it('App 內清單沒有強著作權保留型授權（有的話要在 PR 說明影響）', () => {
    expect(LICENSE_PACKAGES.filter((p) => p.kind === 'strong')).toEqual([]);
  });

  it('搜尋：名稱、授權，不分大小寫、多個關鍵字', () => {
    const list = [
      { name: 'react', version: '19.3.0', license: 'MIT', kind: 'permissive' as const, workspaces: ['app'], textId: null },
      { name: 'react-native-svg', version: '15.16.0', license: 'MIT', kind: 'permissive' as const, workspaces: ['app'], textId: null },
      { name: 'lightningcss', version: '1.33.0', license: 'MPL-2.0', kind: 'weak' as const, workspaces: ['app'], textId: null },
    ];
    expect(searchLicenses(list, '').length).toBe(3);
    expect(searchLicenses(list, 'REACT').map((p) => p.name)).toEqual(['react', 'react-native-svg']);
    expect(searchLicenses(list, 'react svg').map((p) => p.name)).toEqual(['react-native-svg']);
    expect(searchLicenses(list, 'mpl').map((p) => p.name)).toEqual(['lightningcss']);
  });

  it('公開資料來源與授權依 LIFE_SOURCES（不列權杖端點），含 Open-Meteo CC BY 4.0 與政府資料開放授權', () => {
    const rows = dataSourceLicenses();
    expect(rows.some((r) => r.id === 'tdxToken')).toBe(false);
    expect(rows.find((r) => r.provider === 'Open-Meteo')?.license).toMatch(/CC BY 4\.0/);
    expect(rows.filter((r) => /政府資料開放授權條款/.test(r.license)).length).toBeGreaterThan(3);
    expect(rows.find((r) => r.id === 'traStations')).toBeTruthy();
  });
  it('issue 100：每列都有授權名稱、App 的處理、查證日期；Open-Meteo 附 CC BY 標示與條款網址；暫停的來源標示出來', () => {
    const rows = dataSourceLicenses();
    for (const r of rows) {
      expect(r.licenseName).toBeTruthy();
      expect(r.processing).toBeTruthy();
      expect(r.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    const om = rows.find((r) => r.provider === 'Open-Meteo')!;
    expect(om).toMatchObject({ attributionText: 'Weather data by Open-Meteo.com', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' });
    expect(rows.find((r) => r.id === 'recall')?.active).toBe(false);
  });
});

describe('issue 106 隱私權政策：通訊錄資料', () => {
  it('1.2.1 補通訊錄資料；同意過 1.2.0 的不用重新同意', () => {
    const body = JSON.stringify(legalDoc('privacy'));
    expect(body).toContain('通訊錄資料');
    expect(body).toContain('預設不分享');
    expect(consentView({ loaded: true, record: { terms: '1.2.0', privacy: '1.2.0', at: '2026-11-28T00:00:00.000Z' } }).needed).toBe(false);
  });
});
