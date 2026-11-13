import * as fs from 'fs';
import * as path from 'path';
import { applySync, emptySync, liveRows } from '../src/data/sync';

describe('同步快取', () => {
  it('以 id upsert，較舊版本不覆蓋，軟刪除不出現在清單', () => {
    let s = applySync(emptySync, {
      cursor: 'c1',
      changes: { membership: [{ id: 'm1', updatedAt: '2026-11-13T01:00:00.000Z', isDeleted: false, displayName: '爸爸' }] },
    });
    s = applySync(s, {
      cursor: 'c2',
      changes: {
        membership: [
          { id: 'm1', updatedAt: '2026-11-13T00:00:00.000Z', isDeleted: false, displayName: '舊名' },
          { id: 'm2', updatedAt: '2026-11-13T02:00:00.000Z', isDeleted: true, displayName: '媽媽' },
        ],
      },
    });
    expect(s.cursor).toBe('c2');
    expect(liveRows<{ displayName: string }>(s, 'membership').map((r) => r.displayName)).toEqual(['爸爸']);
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
});
