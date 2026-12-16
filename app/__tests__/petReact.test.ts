import { onPetReact, recordPetReact, resetPetReacts, takePetReacts } from '../src/data/petReact';

const done = [{ entity: 'planCompletion', entityId: 'c1', kind: 'create' as const, fields: { eventId: 'e1' } }];
const bought = [{ entity: 'purchase', entityId: 'p1', kind: 'create' as const, fields: { ownerUserId: null } }];

describe('issue 199 寵物反應的累積與即時事件', () => {
  beforeEach(() => resetPetReacts());

  it('寵物頁沒開時累積，打開時取出並清空', () => {
    recordPetReact(done, 0);
    recordPetReact(bought, 1);
    expect(takePetReacts()).toEqual([{ kind: 'todo', module: 'plans' }, { kind: 'purchase', module: 'inventory' }]);
    expect(takePetReacts()).toEqual([]);
  });

  it('同類 5 分鐘內不重複通知', () => {
    const seen: string[] = [];
    onPetReact((e) => seen.push(e.kind));
    recordPetReact(done, 0);
    recordPetReact(done, 60000);
    expect(seen).toEqual(['todo']);
  });

  it('寵物頁當下播過的不再補播；今天頁卡片只聽不取', () => {
    const page: string[] = [], card: string[] = [];
    const off = onPetReact((e) => page.push(e.kind), true);
    onPetReact((e) => card.push(e.kind));
    recordPetReact(done, 0);
    expect(page).toEqual(['todo']);
    expect(card).toEqual(['todo']);
    expect(takePetReacts()).toEqual([]);
    off();
    recordPetReact(bought, 1);
    expect(takePetReacts()).toEqual([{ kind: 'purchase', module: 'inventory' }]);
  });
});
