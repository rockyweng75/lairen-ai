import { applyOp, emptyMaterialized, entityModule, getModule, HlcClock, setDevModules, availableModules, type Op } from '@home/shared';
import type { Mutation } from '../src/data/mutations';
import { mutations } from '../src/data/mutations';
import { sampleNotes } from '../src/modules/sample/data';
import { appModule } from '../src/modules/registry';
import type { SyncState } from '../src/data/sync';

jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  const clock = new HlcClock('d', undefined, () => Date.now() + seq);
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string): Mutation {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'mom' } as Op));
      return mu;
    },
  };
}

describe('範例模組模組', () => {
  it('已註冊：shared 清單、App 註冊表、資料表歸屬', () => {
    expect(getModule('sample')?.name).toBe('範例模組');
    expect(appModule('sample')?.route).toBe('/sample');
    expect(entityModule('sampleNote')).toBe('sample');
  });

  it('只在開發版出現', () => {
    expect(availableModules().some((m) => m.key === 'sample')).toBe(false);
    setDevModules(true);
    expect(availableModules().some((m) => m.key === 'sample')).toBe(true);
    setDevModules(false);
  });

  it('新增要有內容，刪除是軟刪除、可以復原', () => {
    const d = device();
    expect(mutations.addSampleNote('  ')).toBe('請輸入內容');
    const m = d.run(mutations.addSampleNote(' 整理陽台 ', '2026-12-01T00:00:00Z'));
    expect(sampleNotes(d.s).map((n) => n.text)).toEqual(['整理陽台']);
    d.run(mutations.deleteSampleNote(m.ids!.id));
    expect(sampleNotes(d.s)).toEqual([]);
    d.run(mutations.restoreSampleNote(m.ids!.id));
    expect(sampleNotes(d.s)).toHaveLength(1);
  });
});
