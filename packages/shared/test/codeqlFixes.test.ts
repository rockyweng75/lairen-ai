import { describe, expect, it } from 'vitest';
import { applyOp, emptyMaterialized, formatHlc, isUnsafeKey, type Op } from '../src/oplog';
import { trimTrailing } from '../src/trim';
import { shortTrainType } from '../src/life/tdx';

const op = (o: Partial<Op>): Op => ({ id: 'o1', device: 'd1', seq: 1, hlc: formatHlc({ ms: 1000, counter: 0, device: 'd1' }), author: 'mom', entity: 'items', entityId: 'i1', kind: 'create', fields: { name: '牛奶' }, ...o } as Op);

describe('CodeQL 修正', () => {
  it('其他裝置送來的紀錄不能改到物件原型', () => {
    const m = emptyMaterialized();
    applyOp(m, op({ entityId: '__proto__', fields: { polluted: true } }));
    applyOp(m, op({ entity: 'constructor' }));
    applyOp(m, op({ device: '__proto__' }));
    applyOp(m, op({ id: 'o2', fields: { ['__proto__']: { polluted: true }, constructor: 'x', name: '牛奶' } }));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(m.entities)).toEqual(['items']);
    expect(Object.keys(m.entities.items)).toEqual(['i1']);
    expect(m.entities.items.i1.name).toBe('牛奶');
    expect(Object.prototype.hasOwnProperty.call(m.entities.items.i1, 'constructor')).toBe(false);
    expect(isUnsafeKey('prototype')).toBe(true);
    expect(isUnsafeKey('items')).toBe(false);
  });
  it('去掉尾端字元不用正規式，結果一樣', () => {
    expect(trimTrailing('https://a.tw///', '/')).toBe('https://a.tw');
    expect(trimTrailing('abc==', '=')).toBe('abc');
    expect(trimTrailing('abc', '=')).toBe('abc');
    expect(trimTrailing('////', '/')).toBe('');
    const long = '/'.repeat(50000) + 'x';
    expect(trimTrailing(long, '/')).toBe(long);
  });
  it('車種名稱去掉括號', () => {
    expect(shortTrainType('新自強(EMU3000)')).toBe('新自強');
    expect(shortTrainType('(測試)')).toBe('台鐵');
  });
});
