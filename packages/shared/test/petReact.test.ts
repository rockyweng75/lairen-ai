import { describe, expect, it } from 'vitest';
import { EMPTY_PET_REACT_QUEUE, PET_REACT_GAP_MS, petReactOf, pushPetReact, type OpDraft } from '../src';

const c = (entity: string, fields: Record<string, unknown> = {}): OpDraft => ({ entity, entityId: entity + '1', kind: 'create', fields });

describe('issue 199 寵物對家事的反應', () => {
  it('寫入對應的反應', () => {
    expect(petReactOf([c('planCompletion', { eventId: 'e1' })])).toEqual({ kind: 'todo', module: 'plans' });
    expect(petReactOf([c('purchase', { ownerUserId: null }), c('transaction', { type: 'In' })])).toEqual({ kind: 'purchase', module: 'inventory' });
    expect(petReactOf([c('transaction', { type: 'Discard' })])).toEqual({ kind: 'discard', module: 'inventory' });
    expect(petReactOf([c('assetEvent', { type: 'Repair' })])).toEqual({ kind: 'care', module: 'inventory' });
    expect(petReactOf([c('vehicleRecord', { type: 'Service' })])).toEqual({ kind: 'care', module: 'vehicle' });
  });

  it('個人帳採購、用掉、其他紀錄、刪除與復原不反應', () => {
    expect(petReactOf([c('purchase', { ownerUserId: 'u1' })])).toBeNull();
    expect(petReactOf([c('transaction', { type: 'Use' })])).toBeNull();
    expect(petReactOf([c('vehicleRecord', { type: 'Fuel' })])).toBeNull();
    expect(petReactOf([c('ledgerEntry')])).toBeNull();
    expect(petReactOf([{ entity: 'planCompletion', entityId: 'x', kind: 'delete' }])).toBeNull();
    expect(petReactOf([])).toBeNull();
  });

  it('同一次寫入只取最重要的：待辦 > 採購 > 丟棄 > 保養', () => {
    expect(petReactOf([c('transaction', { type: 'Discard' }), c('purchase'), c('planCompletion')])?.kind).toBe('todo');
    expect(petReactOf([c('assetEvent', { type: 'Maintenance' }), c('transaction', { type: 'Discard' })])?.kind).toBe('discard');
  });

  it('同類 5 分鐘內只算一次；不同類照算；最多留 3 件', () => {
    let q = pushPetReact(EMPTY_PET_REACT_QUEUE, 'todo', 0);
    expect(pushPetReact(q, 'todo', PET_REACT_GAP_MS - 1)).toBe(q);
    q = pushPetReact(q, 'todo', PET_REACT_GAP_MS);
    expect(q.items).toEqual(['todo', 'todo']);
    q = pushPetReact(pushPetReact(q, 'purchase', 1), 'care', 2);
    expect(q.items).toEqual(['todo', 'purchase', 'care']);
    q = pushPetReact(q, 'discard', 3);
    expect(q.items).toEqual(['purchase', 'care', 'discard']);
  });
});
