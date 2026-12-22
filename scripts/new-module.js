#!/usr/bin/env node
/**
 * 模組腳手架（issue 251）：產生一個可以直接開啟的新模組，並在各註冊表登記。
 *
 *   npm run new-module -- <key> --name 中文名稱 [--accent 既有模組色] [--dev-only] [--dry-run]
 *
 * 產生：
 *   app/src/modules/<key>/{module.ts,ui.tsx,mutations.ts,data.ts,components/<Key>TodayCard.tsx,screens/<Key>Screen.tsx}
 *   app/src/app/<key>.tsx（路由只轉出模組畫面）
 *   app/__tests__/<key>Module.test.ts、e2e/<key>.web.js
 * 登記：packages/shared/src/modules.ts（MODULE_KEYS、MODULE_REGISTRY）、app/src/modules/{registry,ui,mutations}.ts、
 *       design/tokens.json 的模組色（沒有 --accent 時新增 <key>、<key>-tint，之後要換成設計好的顏色）
 * 範例模組 app/src/modules/sample 就是用這支腳本產生的（--accent inventory --dev-only）。規則見 docs/module-guide.md。
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const key = args.find((a, i) => !a.startsWith('--') && !['--name', '--accent'].includes(args[i - 1]));
const name = opt('name');
const accentOpt = opt('accent');
const devOnly = flag('dev-only');
const dry = flag('dry-run');

function fail(msg) {
  console.error(`new-module：${msg}`);
  process.exit(1);
}

if (!key || !/^[a-z][a-zA-Z0-9]{1,23}$/.test(key)) fail('請給模組 key（英文小寫開頭、2–24 字，例：garden）');
if (!name || !name.trim()) fail('請用 --name 給中文名稱（例：--name 園藝）');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const writes = [];
const write = (p, s) => writes.push([p, s]);

const shared = read('packages/shared/src/modules.ts');
if ((shared.match(/MODULE_KEYS = \[[^\]]*\]/)?.[0] ?? '').includes(`'${key}'`)) fail(`模組 ${key} 已經存在`);
if (fs.existsSync(path.join(ROOT, 'app/src/modules', key))) fail(`app/src/modules/${key} 已經存在`);
if (fs.existsSync(path.join(ROOT, 'app/src/app', `${key}.tsx`)) || fs.existsSync(path.join(ROOT, 'app/src/app', key))) fail(`路由 /${key} 已經被使用`);

const Pascal = key[0].toUpperCase() + key.slice(1);
const entity = `${key}Note`;
const tokens = JSON.parse(read('design/tokens.json'));
const colorTokens = tokens.color.tokens;
const accent = accentOpt ?? key;
if (accentOpt && !colorTokens.some((t) => t.name === accentOpt) ) fail(`沒有 ${accentOpt} 這個模組色（design/tokens.json）`);
if (accentOpt && !colorTokens.some((t) => t.name === `${accentOpt}-tint`)) fail(`${accentOpt} 沒有對應的 ${accentOpt}-tint`);

// ── 註冊：shared manifest ──
const orders = [...shared.matchAll(/sortOrder: (\d+)/g)].map((m) => Number(m[1]));
const sortOrder = Math.max(...orders) + 1;
const MANIFEST_ANCHOR = '  // new-module: manifest';
if (!shared.includes(MANIFEST_ANCHOR)) fail('packages/shared/src/modules.ts 找不到 new-module 標記');
let nextShared = shared.replace(/(export const MODULE_KEYS = \[[^\]]*)\] as const;/, `$1, '${key}'] as const;`);
nextShared = nextShared.replace(MANIFEST_ANCHOR, `  defineModule({ key: '${key}', name: '${name.trim()}', required: false, comingSoon: false, defaultEnabled: false, sortOrder: ${sortOrder}, icon: 'tip', entities: ['${entity}']${devOnly ? ', devOnly: true' : ''} }),\n${MANIFEST_ANCHOR}`);
write('packages/shared/src/modules.ts', nextShared);

// ── 註冊：App 端三個註冊表（在 new-module 標記處插入） ──
function register(file, edits) {
  let s = read(file);
  for (const [anchor, text] of edits) {
    if (!s.includes(anchor)) fail(`${file} 找不到標記「${anchor}」`);
    s = s.replace(anchor, `${text}${anchor}`);
  }
  write(file, s);
}
register('app/src/modules/registry.ts', [
  ['// new-module: import', `import { ${key}Module } from './${key}/module';\n`],
  ['/* new-module: list */', `, ${key}Module`],
]);
register('app/src/modules/ui.ts', [
  ['// new-module: import', `import { ${key}Ui } from './${key}/ui';\n`],
  ['/* new-module: list */', `, ${key}Ui`],
]);
register('app/src/modules/mutations.ts', [
  ['// new-module: import', `import { ${key}Mutations } from './${key}/mutations';\n`],
  ['/* new-module: parts */', `, ${key}Mutations`],
  ['/* new-module: type */', ` & typeof ${key}Mutations`],
]);

// ── 模組色（沒有指定既有模組色時新增，顏色先用中性的藍綠，之後請換成設計好的顏色） ──
if (!accentOpt) {
  const at = colorTokens.findIndex((t) => t.name === 'paper-ink');
  const add = [
    { name: key, value: { light: '#0F766E', dark: '#5EC4B6' }, usage: `${name.trim()}模組主色（腳手架產生，請換成設計好的顏色）。` },
    { name: `${key}-tint`, value: { light: '#E0F2EF', dark: '#173431' }, usage: `${name.trim()}模組淡底。` },
  ];
  colorTokens.splice(at >= 0 ? at : colorTokens.length, 0, ...add);
  write('design/tokens.json', `${JSON.stringify(tokens, null, 1)}\n`);
}

// ── 模組檔案 ──
const M = `app/src/modules/${key}`;
write(`${M}/module.ts`, `import type { AppModule } from '../types';
import { ${key}Notes } from './data';

/** ${name}：模組定義（App 端擴充點見 modules/types.ts；名稱與資料表在 @home/shared 的 MODULE_REGISTRY） */
export const ${key}Module: AppModule = {
  key: '${key}',
  route: '/${key}',
  // 路由第一段屬於這個模組：模組停用時不能進、上鎖時要驗證
  areas: ['${key}'],
  accent: '${accent}',
  summary: (s) => {
    const n = ${key}Notes(s).length;
    return n ? \`\${n} 則筆記\` : '還沒有筆記';
  },
  // 助手說明 assistHelp 只寫已經有意圖支援的說法（意圖目前在 @home/shared ai/intentCatalog）
};
`);

write(`${M}/data.ts`, `import { liveRows, type SyncState } from '../../data/sync';

/** ${name}的資料（只讀；寫入在 mutations.ts） */
export interface ${Pascal}NoteRow { id: string; text: string; createdAt: string; isDeleted?: boolean }

export const ${Pascal.toUpperCase()}_NOTE_MAX = 60;

/** 筆記（新的在前） */
export function ${key}Notes(s: SyncState): ${Pascal}NoteRow[] {
  return liveRows<${Pascal}NoteRow>(s, '${entity}').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
`);

write(`${M}/mutations.ts`, `import { create, del, restore, uuid, type Mutation } from '../../data/mutationKit';
import { ${Pascal.toUpperCase()}_NOTE_MAX } from './data';

/**
 * ${name}的寫入：只寫自己宣告的資料表（${entity}）。
 * 驗證在這裡做（沒有伺服器可擋），失敗回傳中文訊息；刪除一律軟刪除，畫面提供「復原」。
 */
export const ${key}Mutations = {
  add${Pascal}Note(text: string, nowIso: string = new Date().toISOString()): Mutation | string {
    const v = text.trim();
    if (!v) return '請輸入內容';
    if (v.length > ${Pascal.toUpperCase()}_NOTE_MAX) return \`內容最多 \${${Pascal.toUpperCase()}_NOTE_MAX} 字\`;
    const id = uuid();
    return { label: \`新增「\${v}」\`, ops: [create('${entity}', id, { text: v, createdAt: nowIso })], ids: { id } };
  },
  delete${Pascal}Note(id: string): Mutation {
    return { label: '刪除筆記', ops: [del('${entity}', id)] };
  },
  restore${Pascal}Note(id: string): Mutation {
    return { label: '復原筆記', ops: [restore('${entity}', id)] };
  },
};
`);

write(`${M}/ui.tsx`, `import type { ModuleUi } from '../types';
import { ${Pascal}TodayCard } from './components/${Pascal}TodayCard';

/** ${name}的畫面擴充點（首頁卡片；其他擴充點見 modules/types.ts 的 ModuleUi） */
export const ${key}Ui: ModuleUi = {
  key: '${key}',
  HomeCard: ${Pascal}TodayCard,
};
`);

write(`${M}/components/${Pascal}TodayCard.tsx`, `import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text } from 'react-native';
import { LOCKED_TEXT } from '../../../data/moduleLock';
import { useSession } from '../../../data/session';
import { useModuleLocks } from '../../../features/AppLock';
import { useTheme } from '../../../theme';
import { ${key}Notes } from '../data';

/** 今天頁的${name}卡片（模組啟用時才顯示；上鎖時不顯示內容） */
export function ${Pascal}TodayCard(_: { today: string }) {
  const t = useTheme();
  const router = useRouter();
  const { sync } = useSession();
  const { hidden } = useModuleLocks();
  const locked = hidden.has('${key}');
  const latest = useMemo(() => (locked ? null : ${key}Notes(sync)[0] ?? null), [sync, locked]);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/${key}')}
      testID="today-${key}"
      style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[1] }}
    >
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>${name.trim()}</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>{locked ? LOCKED_TEXT : latest ? latest.text : '還沒有筆記，點一下新增'}</Text>
    </Pressable>
  );
}
`);

write(`${M}/screens/${Pascal}Screen.tsx`, `import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet, Button, EmptyState, Fab, fabClearance, FormField, ModuleHeader, SwipeGroup, SwipeRow, useToast } from '../../../components';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { ThemeProvider, useTheme } from '../../../theme';
import { ${key}Notes } from '../data';

/** ${name}：清單＋新增面板（BottomSheet）＋左滑刪除（可復原） */
export default function ${Pascal}Screen() {
  return (
    <ThemeProvider module="${accent}">
      <${Pascal}List />
    </ThemeProvider>
  );
}

function ${Pascal}List() {
  const t = useTheme();
  const toast = useToast();
  const { sync, mutate } = useSession();
  const notes = useMemo(() => ${key}Notes(sync), [sync]);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  const save = () => {
    const m = mutations.add${Pascal}Note(draft ?? '');
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: \`已新增「\${(draft ?? '').trim()}」\`, onUndo: async () => mutate(mutations.delete${Pascal}Note(m.ids!.id)) });
    setDraft(null);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.bg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><ModuleHeader title="${name.trim()}" testID="${key}-header" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: fabClearance(t), gap: t.space[3] }} testID="${key}-list">
        {!notes.length ? <EmptyState icon="tip" text="還沒有筆記。按右下 ＋ 新增。" /> : null}
        <SwipeGroup>
          {notes.map((n) => (
            <SwipeRow
              key={n.id}
              id={n.id}
              testID={\`${key}-\${n.text}\`}
              actions={[{ label: '刪除', icon: 'delete', onPress: () => {
                mutate(mutations.delete${Pascal}Note(n.id));
                toast.show({ message: \`已刪除「\${n.text}」\`, onUndo: async () => mutate(mutations.restore${Pascal}Note(n.id)) });
              } }]}
            >
              <Text style={[t.type.body, { color: t.c.ink }]}>{n.text}</Text>
            </SwipeRow>
          ))}
        </SwipeGroup>
      </ScrollView>
      <Fab label="新增筆記" onPress={() => { setError(undefined); setDraft(''); }} testID="${key}-add" />
      <BottomSheet visible={draft !== null} onClose={() => setDraft(null)} title="新增筆記" testID="${key}-sheet" footer={<Button label="儲存" onPress={save} block testID="${key}-save" />}>
        <FormField label="內容" value={draft ?? ''} onChangeText={setDraft} placeholder="例：週末整理陽台" error={error} testID="${key}-text" />
      </BottomSheet>
    </SafeAreaView>
  );
}
`);

write(`app/src/app/${key}.tsx`, `// 路由檔只轉出模組畫面（畫面在 modules/${key}）
export { default } from '../modules/${key}/screens/${Pascal}Screen';
`);

write(`app/__tests__/${key}Module.test.ts`, `import { applyOp, emptyMaterialized, entityModule, getModule, HlcClock${devOnly ? ', setDevModules, availableModules' : ''}, type Op } from '@home/shared';
import type { Mutation } from '../src/data/mutations';
import { mutations } from '../src/data/mutations';
import { ${key}Notes } from '../src/modules/${key}/data';
import { appModule } from '../src/modules/registry';
import type { SyncState } from '../src/data/sync';

jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => \`00000000-0000-4000-8000-\${String(++n).padStart(12, '0')}\` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  const clock = new HlcClock('d', undefined, () => Date.now() + seq);
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string): Mutation {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: \`d-\${seq + 1}-\${i}\`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'mom' } as Op));
      return mu;
    },
  };
}

describe('${name.trim()}模組', () => {
  it('已註冊：shared 清單、App 註冊表、資料表歸屬', () => {
    expect(getModule('${key}')?.name).toBe('${name.trim()}');
    expect(appModule('${key}')?.route).toBe('/${key}');
    expect(entityModule('${entity}')).toBe('${key}');
  });
${devOnly ? `
  it('只在開發版出現', () => {
    expect(availableModules().some((m) => m.key === '${key}')).toBe(false);
    setDevModules(true);
    expect(availableModules().some((m) => m.key === '${key}')).toBe(true);
    setDevModules(false);
  });
` : ''}
  it('新增要有內容，刪除是軟刪除、可以復原', () => {
    const d = device();
    expect(mutations.add${Pascal}Note('  ')).toBe('請輸入內容');
    const m = d.run(mutations.add${Pascal}Note(' 整理陽台 ', '2026-12-01T00:00:00Z'));
    expect(${key}Notes(d.s).map((n) => n.text)).toEqual(['整理陽台']);
    d.run(mutations.delete${Pascal}Note(m.ids!.id));
    expect(${key}Notes(d.s)).toEqual([]);
    d.run(mutations.restore${Pascal}Note(m.ids!.id));
    expect(${key}Notes(d.s)).toHaveLength(1);
  });
});
`);

write(`e2e/${key}.web.js`, `// ${name.trim()}（腳手架產生）：在家庭與設定開啟模組 → 今天頁出現卡片 → 新增筆記（BottomSheet）→ 左滑刪除 → 復原
// 用法：網頁版（8081）啟動後執行 node e2e/${key}.web.js${devOnly ? '\n// 開發用模組只在開發版出現：EXPO_PUBLIC_DEV_MODULES=1 npx expo export --platform web 後再測' : ''}
const { chromium } = require('playwright');
const { acceptConsent } = require('./lib/consent');
const { hh } = require('./lib/household');
const APP = process.env.APP ?? 'http://localhost:8081';

async function swipe(A, testID) {
  const box = await A.getByTestId(\`\${testID}-card\`).boundingBox();
  await A.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 16; i++) await A.mouse.move(box.x + box.width * 0.7 - i * 15, box.y + box.height / 2);
  await A.mouse.up();
  await A.waitForTimeout(400);
}

(async () => {
  const browser = await chromium.launch();
  const fails = [];
  const errs = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? '  ✓' : '  ✗', msg); };
  const A = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  A.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  try {
    await A.goto(\`\${APP}/\`);
    await acceptConsent(A);
    await A.getByTestId('go-create').click();
    await A.getByTestId('household-name').fill('測試的家');
    await A.getByTestId('display-name').fill('媽媽');
    await A.getByTestId('name-next').click();
    await A.getByTestId('create-submit').click();
    await A.getByTestId('access-next').click();
    await A.getByTestId('spaces-next').click();
    await A.getByTestId('items-skip').click();
    await A.getByTestId('home-scan').waitFor();
    check(await A.getByTestId('today-${key}').count() === 0, '模組還沒開時今天頁沒有卡片');

    await A.goto(\`\${APP}/household\`);
    await (await hh(A, 'modules')).getByTestId('module-toggle-${key}').click();
    await A.getByText('已啟用${name.trim()}').waitFor();
    await A.goto(\`\${APP}/\`);
    await A.getByTestId('today-${key}').waitFor();
    check(true, '開啟後今天頁出現卡片');

    await A.getByTestId('today-${key}').click();
    await A.getByTestId('${key}-add').click();
    await A.getByTestId('${key}-save').click();
    check(await A.getByText('請輸入內容').count() > 0, '空白內容不能儲存');
    await A.getByTestId('${key}-text').fill('整理陽台');
    await A.getByTestId('${key}-save').click();
    await A.getByText('已新增「整理陽台」').waitFor();
    check(await A.getByTestId('${key}-整理陽台').count() === 1, '清單出現新筆記');

    await A.getByTestId('${key}-sheet').waitFor({ state: 'hidden' }).catch(() => undefined);
    await A.waitForTimeout(800);
    await swipe(A, '${key}-整理陽台');
    await A.getByTestId('${key}-整理陽台-action-0').click();
    await A.getByText('已刪除「整理陽台」').waitFor();
    check(await A.getByTestId('${key}-整理陽台').count() === 0, '左滑刪除');
    await A.getByText('復原').click();
    await A.getByTestId('${key}-整理陽台').waitFor();
    check(true, '刪除可以復原');
  } catch (e) {
    fails.push(String(e).slice(0, 300));
    console.log('ERROR', String(e).slice(0, 500));
  }
  if (errs.length) console.log('page errors:', errs);
  await browser.close();
  console.log(fails.length ? \`FAIL \${fails.length}\` : 'PASS');
  process.exit(fails.length ? 1 : 0);
})();
`);

// ── 寫入 ──
for (const [p, s] of writes) {
  if (dry) { console.log(`（試跑）${p}`); continue; }
  fs.mkdirSync(path.dirname(path.join(ROOT, p)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, p), s);
  console.log(`寫入 ${p}`);
}
if (!dry && !accentOpt) execSync('npm run gen:tokens -w app', { cwd: ROOT, stdio: 'inherit' });
if (!dry) {
  console.log(`
完成。接下來：
  npm run build -w @home/shared && npm test -w app -- ${key}Module moduleRegistry
  依 docs/module-guide.md 改成真正的功能（資料表、畫面、首頁卡片），${accentOpt ? '' : '把 design/tokens.json 的模組色換成設計好的顏色、'}更新 docs/data-model.md`);
}
