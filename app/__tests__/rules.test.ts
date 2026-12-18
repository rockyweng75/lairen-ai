import * as fs from 'fs';
import * as path from 'path';
import { liveRows } from '../src/data/sync';

describe('本機資料', () => {
  it('軟刪除不出現在清單', () => {
    const s = { entities: { member: { m1: { id: 'm1', displayName: '爸爸', isDeleted: false, createdAt: '', updatedAt: '', createdBy: null }, m2: { id: 'm2', displayName: '媽媽', isDeleted: true, createdAt: '', updatedAt: '', createdBy: null } } } };
    expect(liveRows<{ displayName: string }>(s, 'member').map((r) => r.displayName)).toEqual(['爸爸']);
  });
});

describe('設計規則', () => {
  it('src 內除了 tokens.ts 不得寫死色碼', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx?|js)$/.test(f) && !p.endsWith(path.join('theme', 'tokens.ts'))) {
          if (/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(fs.readFileSync(p, 'utf8'))) offenders.push(p);
        }
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    expect(offenders).toEqual([]);
  });

  it('不使用「⋯」選單', () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (fs.readFileSync(p, 'utf8').includes('⋯')) hits.push(p);
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    expect(hits).toEqual([]);
  });

  it('圖示一律用線條圖示（Icon），不用 emoji 或符號字元當圖示', () => {
    // 這些字元過去被拿來當圖示；說明文字裡的「按右下 ＋」與路徑分隔「›」不算
    const glyph = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|[✎🗑✓‹▾✕☑⚙▦◉▤✦☐◎◔○★⌂⌖☺]/u;
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (!/^\s*(\/\/|\*|\/\*)/.test(line) && glyph.test(line)) hits.push(`${path.relative(path.join(__dirname, '..'), p)}:${i + 1}`);
        });
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    expect(hits).toEqual([]);
  });

  it('開關一律用 Toggle（issue 239），不直接用 Switch', () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.tsx$/.test(f) && !p.endsWith(path.join('components', 'Toggle.tsx')) && /<Switch\b/.test(fs.readFileSync(p, 'utf8'))) hits.push(p);
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    expect(hits).toEqual([]);
  });
});
