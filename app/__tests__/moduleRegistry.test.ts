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
    expect(appModules().map((m) => m.key)).toEqual(availableModules().map((m) => m.key));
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
 * 模組界線（issue 248）：已搬進 modules/<key>/ 的模組，核心（modules 以外）不可直接引用或用 key 字串判斷。
 * 例外要寫原因；issue 249、250 會逐步移除。
 */
describe('模組界線', () => {
  const MIGRATED = ['pet'];
  const ALLOW: Record<string, string> = {
    // 路由檔（expo-router 規定放在 app/）只轉出模組畫面
    'app/pet.tsx': 'route', 'app/pet-ar.tsx': 'route',
    // issue 249 會把寵物的寫入搬到 modules/pet/mutations.ts
    'data/mutations.ts': 'issue 249',
  };
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) { if (p !== path.join(SRC, 'modules')) walk(p); }
      else if (/\.tsx?$/.test(f)) files.push(p);
    }
  };
  walk(SRC);
  it.each(MIGRATED)('核心不引用 modules/%s，也不用模組 key 字串判斷', (key) => {
    const hits = files.filter((p) => {
      const rel = path.relative(SRC, p).split(path.sep).join('/');
      if (ALLOW[rel] || rel === 'theme/tokens.ts') return false;
      const src = fs.readFileSync(p, 'utf8');
      return src.includes(`modules/${key}/`) || new RegExp(`['"]${key}['":]`).test(src);
    });
    expect(hits.map((p) => path.relative(SRC, p))).toEqual([]);
  });
});
