import { addDays, applyOp, emptyMaterialized, formatHlc, HlcClock, type Op } from '@home/shared';
import { dueViews } from '../src/data/history';
import { homeSummary, itemViews, type ItemRow } from '../src/modules/inventory/data';
import { shoppingViews } from '../src/modules/ledger/data';
import { commitLocal, currentWidgetData, PROFILE_KEY, setLiveSession, type Profile } from '../src/data/localStore';
import { mutations, type Mutation } from '../src/data/mutations';
import { petMutations } from '../src/modules/pet/mutations';
import { opStore } from '../src/data/opstore';
import { persist } from '../src/data/persist';
import { getRow, liveRows, type SyncState } from '../src/data/sync';
import { snapshotKey } from '../src/data/syncManager';
import { restockViews } from '../src/modules/inventory/usage';
import { petWidgetView, type WidgetPet } from '../src/modules/pet/widget';
import { carrierLink, deepLink, nextCarrier, pickCarrier, WIDGET_LINKS, widgetData, widgetToggle } from '../src/data/widgets';
import { DEFAULT_PET_PARTS, DEFAULT_PET_SCENE } from '@home/shared';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, getRandomBytes: (k: number) => new Uint8Array(k) };
});

// 測試環境用網頁版的紀錄儲存（localStorage／記憶體）取代 SQLite
jest.mock('../src/data/opstore', () => jest.requireActual('../src/data/opstore.ts'));

const today = '2026-11-14';
const ME = 'member-me';

function device() {
  const m = emptyMaterialized();
  const ops: Op[] = [];
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    m, ops,
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => {
        const op = { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: ME } as Op;
        ops.push(op);
        applyOp(m, op);
      });
      return mu as Exclude<T, string>;
    },
    get seq() { return seq; },
  };
}

const item = (d: ReturnType<typeof device>, name: string) => itemViews(d.s).find((i) => i.name === name)!;

/** 一個有效期、低庫存、快用完、保養、待買與帳目的家 */
function home() {
  const d = device();
  d.run(mutations.createHousehold({ name: '我家', memberId: ME, displayName: '爸爸', modules: ['inventory', 'ledger'], spaces: ['廚房'], items: [], devices: {} }));
  const consumable = (name: string, safetyStock: number | null, trackExpiry = false) =>
    d.run(mutations.createConsumable({ name, baseUnit: '包', conversions: [], safetyStock, trackExpiry, defaultLocationId: null, tags: [] }));
  // 鮮奶：10 天後到期（快到期）
  consumable('鮮奶', null, true);
  d.run(mutations.transaction(d.s, item(d, '鮮奶') as ItemRow, { type: 'In', quantity: 2, unit: '包', expiryDate: addDays(today, 10) }));
  // 優格：60 天後到期（不算）
  consumable('優格', null, true);
  d.run(mutations.transaction(d.s, item(d, '優格') as ItemRow, { type: 'In', quantity: 1, unit: '包', expiryDate: addDays(today, 60) }));
  // 洗衣精：低於安全存量（庫存不足，會自動加入清單）
  consumable('洗衣精', 3);
  d.run(mutations.transaction(d.s, item(d, '洗衣精') as ItemRow, { type: 'In', quantity: 1, unit: '包' }));
  // 衛生紙：用完紀錄推估快用完
  consumable('衛生紙', null);
  d.run(mutations.transaction(d.s, item(d, '衛生紙') as ItemRow, { type: 'In', quantity: 12, unit: '包', occurredOn: addDays(today, -29) }));
  for (const n of [-26, -23, -20, -17, -14, -11, -8, -5, -2]) d.run(mutations.markUsedUp(d.s, item(d, '衛生紙'), { amount: 'one', date: addDays(today, n) }));
  // 冷氣：5 天後保養
  const ac = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: '2025-01-01', warrantyUntil: null }));
  d.run(mutations.addSchedule(ac.assetId, { title: '清洗濾網', intervalDays: 30, startFrom: addDays(today, -25) }));
  // 手動加入雞蛋，並記一筆有金額的採購
  d.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
  d.run(mutations.addShopping({ itemId: item(d, '衛生紙').id, name: '衛生紙', quantity: 1, unit: '串' }));
  d.run(mutations.addShopping({ itemId: item(d, '洗衣精').id, name: '洗衣精', quantity: 2, unit: '包' }));
  d.run(mutations.purchase(d.s, { date: today, store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 4321, lines: [{ itemId: null, freeText: '青菜', quantity: 1, unit: '把', amount: 4321 }] }));
  return d;
}

describe('桌面小工具：摘要數字', () => {
  it('與到期總覽、首頁、採購清單一致', () => {
    const d = home();
    const w = widgetData(d.s, { meId: ME, today });
    const due = dueViews(d.s, today);
    const low = homeSummary(d.s, today).low;
    expect(w.ready).toBe(true);
    expect(w.summary.expiring).toBe(due.filter((x) => x.kind === 'expiry').length);
    expect(w.summary.maintenance).toBe(due.filter((x) => x.kind === 'maintenance').length);
    expect(w.summary.restock).toBe(low.length + restockViews(d.s, today, new Set(low.map((i) => i.id))).length);
    expect(w.summary.toBuy).toBe(shoppingViews(d.s, () => '').length);
    expect(w.summary).toEqual({ expiring: 1, restock: 2, toBuy: 3, maintenance: 1 });
  });

  it('#94 倉管上鎖：只顯示「已上鎖・點開解鎖」，不帶數字、名稱', () => {
    const w = widgetData(home().s, { meId: ME, today, lockedModules: ['inventory'] });
    expect(w).toMatchObject({ ready: true, locked: true, shopping: [], summary: { expiring: 0, restock: 0, toBuy: 0, maintenance: 0 } });
    expect(JSON.stringify(w)).not.toMatch(/洗衣精|衛生紙|雞蛋|冷氣/);
    // 其他模組上鎖不影響倉管小工具
    expect(widgetData(home().s, { meId: ME, today, lockedModules: ['ledger'] }).locked).toBeUndefined();
  });

  it('issue 165-B：只有已出售的車時不顯示「記里程」；車輛模組關閉時也不顯示', () => {
    const d = home();
    d.run({ label: '車', ops: [
      { entity: 'module', entityId: 'vehicle', kind: 'create', fields: { key: 'vehicle', isEnabled: true } },
      { entity: 'vehicle', entityId: 'v1', kind: 'create', fields: { name: '家用車', odometer: 0, retired: null } },
    ] } as Mutation);
    expect(widgetData(d.s, { meId: ME, today }).hasVehicle).toBe(true);
    d.run({ label: '出售', ops: [{ entity: 'vehicle', entityId: 'v1', kind: 'patch', fields: { retired: 'sold' } }] } as Mutation);
    expect(widgetData(d.s, { meId: ME, today }).hasVehicle).toBe(false);
    d.run({ label: '恢復', ops: [{ entity: 'vehicle', entityId: 'v1', kind: 'patch', fields: { retired: null } }, { entity: 'module', entityId: 'vehicle', kind: 'patch', fields: { isEnabled: false } }] } as Mutation);
    expect(widgetData(d.s, { meId: ME, today }).hasVehicle).toBe(false);
  });

  it('桌面資料不含金額', () => {
    const w = widgetData(home().s, { meId: ME, today });
    const json = JSON.stringify(w);
    expect(json).not.toMatch(/4321|amount|total|NT\$/);
  });

  it('沒有家庭或已被移出時顯示建立家庭', () => {
    expect(widgetData(device().s, { meId: ME, today }).ready).toBe(false);
    const d = home();
    expect(widgetData(d.s, { meId: 'someone-else', today }).ready).toBe(false);
  });
});

describe('桌面小工具：採購清單', () => {
  it('列出名稱、數量單位與快用完標籤', () => {
    const w = widgetData(home().s, { meId: ME, today });
    const by = Object.fromEntries(w.shopping.map((r) => [r.name, r]));
    expect(by['雞蛋']).toMatchObject({ quantityText: '1 盒', runningOut: false, checked: false });
    expect(by['衛生紙'].runningOut).toBe(true);
    expect(by['洗衣精'].runningOut).toBe(true);
    expect(w.checkedCount).toBe(0);
  });

  it('勾選透過 mutations 產生變更紀錄，再點一次取消', () => {
    const d = home();
    const egg = liveRows<{ id: string; name: string }>(d.s, 'shopping').find((r) => r.name === '雞蛋')!;
    const m = d.run(widgetToggle(d.s, egg.id));
    expect(m.ops).toEqual([{ entity: 'shopping', entityId: egg.id, kind: 'patch', fields: { checked: true } }]);
    expect(widgetData(d.s, { meId: ME, today }).checkedCount).toBe(1);
    d.run(widgetToggle(d.s, egg.id));
    expect(getRow<{ checked: boolean }>(d.s, 'shopping', egg.id)?.checked).toBe(false);
  });

  it('已買或已刪除的項目不能勾', () => {
    const d = home();
    const egg = liveRows<{ id: string; name: string }>(d.s, 'shopping').find((r) => r.name === '雞蛋')!;
    d.run(mutations.deleteShopping(egg.id));
    expect(typeof widgetToggle(d.s, egg.id)).toBe('string');
  });
});

describe('桌面小工具：載具', () => {
  function family() {
    const d = home();
    d.run(mutations.setCarrier(ME, '/AB12C3D'));
    d.run(mutations.joinMember('mom', '媽媽', {}));
    d.run(mutations.setCarrier('mom', '/MOM1234'));
    d.run(mutations.setCarrierShare('mom', true));
    d.run(mutations.joinMember('kid', '小明', {}));
    d.run(mutations.setCarrier('kid', '/KID1234'));
    return d;
  }

  it('自己排第一；家人預設不分享，本人開啟才出示', () => {
    const w = widgetData(family().s, { meId: ME, today });
    expect(w.carriers.map((c) => [c.name, c.code])).toEqual([['爸爸', '/AB12C3D'], ['媽媽', '/MOM1234']]);
  });

  it('關閉分享後不再出示', () => {
    const d = family();
    d.run(mutations.setCarrierShare('mom', false));
    expect(widgetData(d.s, { meId: ME, today }).carriers.map((c) => c.name)).toEqual(['爸爸']);
  });

  it('切換成員會循環', () => {
    const { carriers } = widgetData(family().s, { meId: ME, today });
    expect(nextCarrier(carriers, ME)?.name).toBe('媽媽');
    expect(nextCarrier(carriers, 'mom')?.name).toBe('爸爸');
    expect(pickCarrier(carriers, 'unknown')?.name).toBe('爸爸');
    expect(nextCarrier([], null)).toBeNull();
  });

  it('載具格式錯誤時不寫入', () => {
    expect(typeof mutations.setCarrier(ME, '/abc')).toBe('string');
  });

  it('連結只帶成員 id，不帶載具號碼', () => {
    expect(deepLink(carrierLink('mom'))).toBe('lairen://carrier?member=mom');
    expect(deepLink(WIDGET_LINKS.maintenance)).toBe('lairen://due?filter=maintenance');
  });
});

describe('桌面小工具：背景寫入', () => {
  async function seed() {
    const d = home();
    const hid = liveRows<{ id: string }>(d.s, 'household')[0].id;
    const profile: Profile = { deviceId: 'd', memberId: ME, householdId: hid, seq: d.seq };
    await opStore.clear(hid);
    await opStore.append(hid, d.ops);
    await persist.write(PROFILE_KEY, profile);
    return { d, hid };
  }
  afterEach(() => setLiveSession(null));

  it('App 沒開時直接附加到本機紀錄並更新流水號', async () => {
    const { d, hid } = await seed();
    const egg = liveRows<{ id: string; name: string }>(d.s, 'shopping').find((r) => r.name === '雞蛋')!;
    const m = await commitLocal((s) => widgetToggle(s, egg.id));
    expect(typeof m).not.toBe('string');
    const ops = await opStore.load(hid);
    const last = ops[ops.length - 1];
    expect(last).toMatchObject({ entity: 'shopping', entityId: egg.id, kind: 'patch', device: 'd', seq: d.seq + 1, author: ME });
    expect(last.hlc > d.ops[d.ops.length - 1].hlc).toBe(true);
    expect((await persist.read<Profile>(PROFILE_KEY))?.seq).toBe(d.seq + 1);
    const w = await currentWidgetData(today);
    expect(w.checkedCount).toBe(1);
  });

  it('App 開著時交給工作階段寫入', async () => {
    const d = home();
    const commit = jest.fn((m: Mutation) => d.run(m));
    setLiveSession({ sync: () => d.s, memberId: () => ME, commit });
    const egg = liveRows<{ id: string; name: string }>(d.s, 'shopping').find((r) => r.name === '雞蛋')!;
    await commitLocal((s) => widgetToggle(s, egg.id));
    expect(commit).toHaveBeenCalledTimes(1);
    expect((await currentWidgetData(today)).checkedCount).toBe(1);
  });

  describe('被移除裝置在移除之後的紀錄不顯示，和 App 內一致（#52）', () => {
    const lost = (seq: number, id: string, name: string, hlcMs: number): Op =>
      ({ id: `lost-${seq}`, device: 'lost', seq, hlc: formatHlc({ ms: hlcMs, counter: 0, device: 'lost' }), author: 'm2', entity: 'shopping', entityId: id, kind: 'create', fields: { itemId: null, name, quantity: 1, unit: '個', source: 'Manual', status: 'Pending', checked: false } }) as Op;
    const T = 1_763_100_000_000;
    const revoke = { id: 'rv', device: 'other', seq: 1, hlc: formatHlc({ ms: T + 5, counter: 0, device: 'other' }), author: ME, entity: 'deviceRevoke', entityId: 'lost', kind: 'create', fields: { deviceId: 'lost', member: 'm2', upToSeq: 1 } } as Op;
    const names = async () => (await currentWidgetData(today)).shopping.map((r) => r.name);

    it('移除紀錄在本機紀錄裡', async () => {
      const { hid } = await seed();
      await opStore.append(hid, [lost(1, 's-ok', '移除前加的', T), lost(2, 's-late', '移除後加的', T + 1), revoke]);
      expect(await names()).toContain('移除前加的');
      expect(await names()).not.toContain('移除後加的');
      // 看不到的項目也不能從小工具勾選
      expect(await commitLocal((s) => widgetToggle(s, 's-late'))).toBe('這個項目已經不在待買清單上');
    });

    it('移除紀錄只在快照裡', async () => {
      const { d, hid } = await seed();
      const data = JSON.parse(JSON.stringify(d.m)) as typeof d.m;
      applyOp(data, revoke);
      await persist.write(snapshotKey(hid), { vector: { d: d.seq, other: 1 }, data });
      await opStore.append(hid, [lost(1, 's-ok', '移除前加的', T), lost(2, 's-late', '移除後加的', T + 1)]);
      expect(await names()).toContain('移除前加的');
      expect(await names()).not.toContain('移除後加的');
      await persist.write(snapshotKey(hid), null);
    });
  });

  it('驗證失敗時不寫入', async () => {
    const { hid } = await seed();
    const before = (await opStore.load(hid)).length;
    expect(await commitLocal((s) => widgetToggle(s, 'nope'))).toBe('這個項目已經不在待買清單上');
    expect((await opStore.load(hid)).length).toBe(before);
  });
});

describe('桌面小工具：寵物狀態（issue 210）', () => {
  const now = '2026-11-14T02:00:00.000Z';
  it('模組停用、上鎖、沒有寵物、在家時的內容', () => {
    const d = home();
    expect(petWidgetView(d.s, ME, now).kind).toBe('off');
    d.run({ label: '啟用寵物', ops: [{ entity: 'module', entityId: 'pet', kind: 'create', fields: { key: 'pet', isEnabled: true } }] } as Mutation);
    expect(petWidgetView(d.s, ME, now, ['pet'])).toMatchObject({ kind: 'locked', name: '', svg: '' });
    expect(petWidgetView(d.s, ME, now)).toMatchObject({ kind: 'none', text: '領養一隻寵物' });
    d.run(petMutations.savePet(d.s, ME, { name: '小藍', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE }, 1, '2026-11-14T01:00:00.000Z'));
    const v = petWidgetView(d.s, ME, now);
    expect(v).toMatchObject({ kind: 'alive', name: '小藍' });
    expect(v.svg).toContain('<svg');
    // 倉管上鎖不影響寵物小工具；寵物上鎖時不帶名字
    expect((widgetData(d.s, { meId: ME, today, lockedModules: ['inventory'], nowIso: now }).modules?.PetStatus as WidgetPet).kind).toBe('alive');
    expect((widgetData(d.s, { meId: ME, today, lockedModules: ['pet'], nowIso: now }).modules?.PetStatus as WidgetPet).name).toBe('');
    expect(WIDGET_LINKS.pet).toBe('/pet');
  });
});

describe('App 捷徑設定', () => {
  it('產生長按圖示的靜態捷徑', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { shortcutsXml } = require('../plugins/withAppShortcuts');
    const xml: string = shortcutsXml({ scheme: 'lairen', shortcuts: [{ id: 'scan', label: '掃描', path: '/scan' }, { id: 'ask_photo', label: '拍照問助手', path: '/assistant?action=photo' }] }, 'tw.lairen.app');
    expect(xml).toContain('android:data="lairen://scan"');
    expect(xml).toContain('android:shortcutShortLabel="@string/shortcut_ask_photo"');
    expect(xml).toContain('android:targetClass="tw.lairen.app.MainActivity"');
  });
});
