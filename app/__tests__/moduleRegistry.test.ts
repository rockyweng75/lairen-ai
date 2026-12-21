import fs from 'fs';
import path from 'path';
import { availableModules, MODULE_REGISTRY } from '@home/shared';
import { appModules, checkAppModules, keepPushRecord, moduleOfArea, moduleOfPushKey } from '../src/modules/registry';
import { MODULE_UI } from '../src/modules/ui';
import { WIDGET_NAMES } from '../src/data/widgets';
import { colors } from '../src/theme/tokens';

const SRC = path.join(__dirname, '..', 'src');
const ICONS = fs.readFileSync(path.join(SRC, 'components', 'Icon.tsx'), 'utf8');

describe('App 模組註冊表（issue 248）', () => {
  it('每個開放的模組都有 App 定義，key 與路由區域不重複', () => {
    expect(checkAppModules()).toEqual([]);
    // 開發用模組（範例模組）也要註冊：正式版只是不列出
    expect(appModules().map((m) => m.key)).toEqual(MODULE_REGISTRY.filter((m) => !m.comingSoon).map((m) => m.key));
    expect(availableModules().some((m) => m.devOnly)).toBe(false);
  });
  it('畫面擴充點只登記已註冊的模組', () => {
    const keys = new Set(appModules().map((m) => m.key));
    for (const u of MODULE_UI) expect(keys.has(u.key)).toBe(true);
  });
  it('模組圖示存在、模組色有 tokens（含 Tint）', () => {
    for (const m of MODULE_REGISTRY) expect(ICONS).toMatch(new RegExp(`\\b${m.icon}:`));
    for (const m of appModules()) {
      expect(colors.light[m.accent]).toBeTruthy();
      expect(colors.dark[`${m.accent}Tint` as const]).toBeTruthy();
    }
  });
  it('桌面小工具：模組的小工具名稱已登記（app.json 與 WIDGET_NAMES），且有畫面', () => {
    const appJson = fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8');
    for (const m of appModules()) for (const w of m.widgets ?? []) {
      expect(WIDGET_NAMES).toContain(w.name);
      expect(appJson).toContain(`"${w.name}"`);
      expect(MODULE_UI.find((u) => u.key === m.key)?.widgetViews?.[w.name]).toBeTruthy();
    }
  });
  it('路由區域與推播前綴對應到模組', () => {
    expect(moduleOfArea('pet-ar')).toBe('pet');
    expect(moduleOfArea('circles')).toBe('inventory');
    expect(moduleOfArea('household')).toBeNull();
    expect(moduleOfPushKey('pet:sick:m1')).toBe('pet');
    expect(moduleOfPushKey('life.rain.2026-12-19')).toBe('life');
    expect(moduleOfPushKey('msg:1')).toBeNull();
    const now = Date.parse('2026-12-19T00:00:00Z');
    expect(keepPushRecord('pet:sick:m1', now - 2 * 86400000, now)).toBe(true);
    expect(keepPushRecord('pet:sick:m1', now - 4 * 86400000, now)).toBe(false);
    expect(keepPushRecord('life.rain', now - 60 * 86400000, now)).toBe(true);
  });
});

/**
 * 模組界線（issue 248、250）：
 * - 核心（modules 以外）只能引用 modules/ 的 registry、ui、types、mutations（註冊表與擴充點），不直接引用模組內部，也不用模組 key 字串判斷
 * - modules/A 只能引用 modules/B 的檔案，如果 A 在 @home/shared 清單的 uses 宣告了 B
 * 例外（INTEGRATION）要寫原因；新增核心檔案不要加進來，改用擴充點（docs/module-guide.md）。
 */
const INTEGRATION: Record<string, string> = {
  // 路由檔：expo-router 規定放在 app/，模組的路由群組版面（分段、返回）
  'app/(tabs)/ledger/_layout.tsx': '路由版面', 'app/(tabs)/life/_layout.tsx': '路由版面', 'app/(tabs)/plans/_layout.tsx': '路由版面', 'app/(tabs)/vehicle/_layout.tsx': '路由版面',
  'app/+native-intent.tsx': '外部連結 lairen://life 轉址',
  // 跨模組彙整：今天頁、到期、通知、歷史、搜尋、主動建議、桌面小工具（需要同時讀多個模組）
  'app/(tabs)/home.tsx': '今天頁彙整', 'features/TodaySummaryCards.tsx': '今天頁彙整', 'data/todayPage.ts': '今天頁彙整', 'features/QuickEntrySheet.tsx': '今天頁快速記錄',
  'app/due.tsx': '到期彙整', 'data/notifications.ts': '通知彙整', 'features/useNotifications.ts': '通知彙整', 'features/notifyActions.ts': '通知動作', 'features/PushScheduler.tsx': '推播排程（帳單月曆、親友圈借用）',
  'data/history.ts': '異動紀錄彙整', 'data/lairen.ts': '搜尋彙整', 'features/Lairen.tsx': '統一入口', 'data/suggest.ts': '主動建議彙整', 'data/suggestActions.ts': '主動建議動作', 'features/SuggestCards.tsx': '主動建議',
  'data/widgets.ts': '桌面小工具（倉管）', 'app/messages.tsx': '訊息附帶物品連結', 'app/contacts/index.tsx': '通訊錄連到車輛保險、設備維修',
  // 助手：意圖目錄、確認卡、照片辨識、手機 AI 函式（意圖 schema 與本機模型同步，暫不拆）
  'data/assistant.ts': '助手確認卡', 'data/assistantTalk.ts': '助手直接回答（花費、快過期、位置）', 'features/AssistantCard.tsx': '助手確認卡', 'features/useAssistantChat.ts': '助手', 'data/appFunctions.ts': '手機 AI 函式', 'data/photoPipeline.ts': '收據辨識', 'data/onlineScope.ts': '線上送出範圍（親友圈）', 'data/persona.ts': '來人啊語氣（預算）',
  // 全家共用的設定與資料
  'data/session.tsx': '個人帳加密（帳目欄位）、親友圈快取清除', 'data/sessionTypes.ts': '個人帳加密（帳目欄位）', 'data/householdBackup.ts': '加密備份', 'data/feedback.ts': '回報問題的診斷摘要', 'features/DiagTracker.tsx': '診斷摘要（生活資訊）',
  'features/useGuides.ts': '使用教學（親友圈）', 'app/guides/index.tsx': '使用教學分組', 'app/onboarding/create.tsx': '首次設定選模組',
  // 小工具（#65）：比價、晚餐轉盤、家常菜、剩食、計時器連設備
  'app/tools/index.tsx': '小工具', 'app/tools/compare.tsx': '小工具', 'app/tools/dinner.tsx': '小工具', 'app/tools/dishes.tsx': '小工具', 'app/tools/leftovers.tsx': '小工具', 'app/tools/split.tsx': '小工具', 'app/tools/timers.tsx': '小工具',
  // 寵物對其他模組的事件反應（issue 204）
  'data/petReact.ts': '寵物反應事件來源',
  // 設計 tokens 與預設強調色
  'theme/tokens.ts': 'tokens', 'theme/index.tsx': '預設強調色',
};
const KEYS = ['inventory', 'ledger', 'plans', 'vehicle', 'life', 'pet'];
const MOD_DIR = path.join(SRC, 'modules');
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join('/');
const listFiles = (dir: string): string[] => fs.readdirSync(dir).flatMap((f) => {
  const p = path.join(dir, f);
  return fs.statSync(p).isDirectory() ? listFiles(p) : /\.tsx?$/.test(f) ? [p] : [];
});
const importsOf = (p: string) => [...fs.readFileSync(p, 'utf8').matchAll(/(?:from\s+|import\(\s*)'(\.{1,2}\/[^']+)'/g)].map((m) => path.resolve(path.dirname(p), m[1]));

describe('模組界線', () => {
  const core = listFiles(SRC).filter((p) => !p.startsWith(MOD_DIR + path.sep));
  const isRouteStub = (p: string) => /^\/\/ 路由檔只轉出模組畫面[^\n]*\nexport \{ default \} from '[^']+';\n$/.test(fs.readFileSync(p, 'utf8'));
  it('核心只透過註冊表、擴充點與寫入彙整使用模組', () => {
    const PUBLIC = ['registry', 'ui', 'types', 'mutations'].map((f) => path.join(MOD_DIR, f));
    const bad = core.filter((p) => !INTEGRATION[rel(p)] && !isRouteStub(p))
      .flatMap((p) => importsOf(p).filter((t) => t.startsWith(MOD_DIR + path.sep) && !PUBLIC.includes(t)).map((t) => `${rel(p)} → ${rel(t)}`));
    expect(bad).toEqual([]);
  });
  it('核心不用模組 key 字串判斷', () => {
    const re = new RegExp(`['"](${KEYS.join('|')})['":]`);
    const bad = core.filter((p) => !INTEGRATION[rel(p)] && !isRouteStub(p) && re.test(fs.readFileSync(p, 'utf8'))).map(rel);
    expect(bad).toEqual([]);
  });
  it('模組之間只引用有宣告 uses 的模組', () => {
    const { getModule } = require('@home/shared') as typeof import('@home/shared');
    const bad: string[] = [];
    for (const key of KEYS) for (const p of listFiles(path.join(MOD_DIR, key))) for (const t of importsOf(p)) {
      if (!t.startsWith(MOD_DIR + path.sep)) continue;
      const other = path.relative(MOD_DIR, t).split(path.sep)[0];
      if (!KEYS.includes(other) || other === key) continue;
      if (!(getModule(key)?.uses ?? []).includes(other as never)) bad.push(`${rel(p)} → ${rel(t)}`);
    }
    expect(bad).toEqual([]);
  });
  it('白名單的檔案都還存在（搬走或改用擴充點後要從白名單移除）', () => {
    expect(Object.keys(INTEGRATION).filter((f) => !fs.existsSync(path.join(SRC, f)))).toEqual([]);
  });
});

/** 資料表歸屬（issue 249、250）：每個寫入的資料表都要登記；模組只寫自己的或 uses 模組的資料表；核心不寫模組的資料表 */
describe('寫入的資料表歸屬', () => {
  const { CORE_ENTITIES, MODULE_REGISTRY: REG, entityModule, getModule } = require('@home/shared') as typeof import('@home/shared');
  const WRITE = /\b(?:create|patch|patch_|del|restore)\('([a-zA-Z]+)'/g;
  const writes = (p: string) => [...fs.readFileSync(p, 'utf8').matchAll(WRITE)].map((m) => m[1]);
  const all = listFiles(SRC);
  it('每個寫入的資料表都屬於核心或某個模組', () => {
    const known = new Set<string>([...CORE_ENTITIES, ...REG.flatMap((m) => m.entities)]);
    expect([...new Set(all.flatMap(writes))].filter((e) => !known.has(e))).toEqual([]);
  });
  it('modules/<key>/ 只寫自己或 uses 模組的資料表', () => {
    const bad: string[] = [];
    for (const key of KEYS) {
      const ok = new Set([key, ...(getModule(key)?.uses ?? [])]);
      for (const p of listFiles(path.join(MOD_DIR, key))) for (const e of writes(p)) { const m = entityModule(e); if (!m || !ok.has(m)) bad.push(`${rel(p)} 寫 ${e}`); }
    }
    expect(bad).toEqual([]);
  });
  it('核心不寫模組的資料表（要寫請呼叫模組的 mutations 或掛勾）', () => {
    const bad = all.filter((p) => !p.startsWith(MOD_DIR + path.sep)).flatMap((p) => writes(p).filter((e) => entityModule(e)).map((e) => `${rel(p)} 寫 ${e}`));
    expect(bad).toEqual([]);
  });
  it('寫入彙整的方法名稱不重複', () => {
    const { duplicateMutationNames } = require('../src/modules/mutations') as typeof import('../src/modules/mutations');
    expect(duplicateMutationNames()).toEqual([]);
  });
});
