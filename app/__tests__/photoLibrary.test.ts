import { applyOp, emptyMaterialized, HlcClock, mergeInvoiceRight, parseInvoiceLeft, type Op } from '@home/shared';
import { Platform } from 'react-native';
import { mutations, type Mutation } from '../src/data/mutations';
import { photoPermissionNeeded } from '../src/data/photoPermission';
import { readInvoiceFromImage } from '../src/modules/inventory/invoiceFromImage';
import type { SyncState } from '../src/data/sync';
import { recordsOf, serviceItemsOf, vehicleById, type VehicleRow } from '../src/modules/vehicle/data';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
const mockMediaLibrary = jest.fn(async () => ({ granted: true }));
const mockCameraPerm = jest.fn(async () => ({ granted: true }));
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: () => mockMediaLibrary(),
  requestCameraPermissionsAsync: () => mockCameraPerm(),
}));
jest.mock('expo-notifications', () => ({ requestPermissionsAsync: async () => ({ granted: true }) }));
const mockScanFromURL = jest.fn();
jest.mock('expo-camera', () => ({ scanFromURLAsync: (...a: unknown[]) => mockScanFromURL(...a) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { requestPermission } = require('../src/data/permissions.native') as typeof import('../src/data/permissions.native');

const LEFT = `AB1234567811511131234${'00000104'}${'00000111'}00000000${'12345678'}${'A'.repeat(24)}:**********:2:2:1:鮮奶936ml:1:95`;
const RIGHT = '**可樂:1:49';

function setPlatform(os: string, version: number | string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
  Object.defineProperty(Platform, 'Version', { configurable: true, get: () => version });
}

describe('相片權限依 Android 版本分流（#79）', () => {
  const realOS = Platform.OS;
  const realVersion = Platform.Version;
  afterEach(() => { setPlatform(realOS, realVersion); mockMediaLibrary.mockClear(); mockCameraPerm.mockClear(); });

  it('photoPermissionNeeded：Android 13 以上不需要，12 以下需要；iOS 需要；網頁不需要', () => {
    expect(photoPermissionNeeded('android', 33)).toBe(false);
    expect(photoPermissionNeeded('android', 35)).toBe(false);
    expect(photoPermissionNeeded('android', 32)).toBe(true);
    expect(photoPermissionNeeded('android', 26)).toBe(true);
    expect(photoPermissionNeeded('android', '34')).toBe(false);
    expect(photoPermissionNeeded('android', undefined)).toBe(true);
    expect(photoPermissionNeeded('ios', '17.0')).toBe(true);
    expect(photoPermissionNeeded('web', 0)).toBe(false);
  });
  it.each([33, 34, 35])('Android API %i：「相片」開關只記錄偏好，不呼叫任何相片權限請求', async (v) => {
    setPlatform('android', v);
    expect(await requestPermission('photos')).toBe(true);
    expect(mockMediaLibrary).not.toHaveBeenCalled();
  });
  it.each([26, 30, 32])('Android API %i：請求相簿權限（READ_EXTERNAL_STORAGE）', async (v) => {
    setPlatform('android', v);
    mockMediaLibrary.mockResolvedValueOnce({ granted: false });
    expect(await requestPermission('photos')).toBe(false);
    expect(mockMediaLibrary).toHaveBeenCalledTimes(1);
  });
  it('相機權限不受影響（13 以上照樣請求）', async () => {
    setPlatform('android', 34);
    expect(await requestPermission('camera')).toBe(true);
    expect(mockCameraPerm).toHaveBeenCalledTimes(1);
    expect(mockMediaLibrary).not.toHaveBeenCalled();
  });
});

describe('從相簿的圖讀電子發票 QR（#79）', () => {
  afterEach(() => mockScanFromURL.mockReset());

  it('讀到左右 QR：回傳發票，接上 parseInvoiceLeft／mergeInvoiceRight 的確認流程', async () => {
    mockScanFromURL.mockResolvedValueOnce([{ type: 'qr', data: RIGHT }, { type: 'qr', data: LEFT }]);
    const r = await readInvoiceFromImage('file:///photo.jpg');
    expect(mockScanFromURL).toHaveBeenCalledWith('file:///photo.jpg', expect.arrayContaining(['qr']));
    expect(r).toEqual({ kind: 'invoice', left: LEFT, rights: [RIGHT] });
    if (r.kind !== 'invoice') throw new Error('unreachable');
    const inv = r.rights.reduce((a, x) => mergeInvoiceRight(a, x), parseInvoiceLeft(r.left)!);
    expect(inv.number).toBe('AB12345678');
    expect(inv.lines.map((l) => l.name)).toEqual(['鮮奶936ml', '可樂']);
  });
  it('只有商品條碼：照掃描處理', async () => {
    mockScanFromURL.mockResolvedValueOnce([{ type: 'ean13', data: '4710088412345' }]);
    expect(await readInvoiceFromImage('x')).toEqual({ kind: 'barcode', code: '4710088412345' });
  });
  it('只讀到右側 QR：不算發票（沒有號碼與金額），提示要左側或改用收據辨識', async () => {
    mockScanFromURL.mockResolvedValueOnce([{ type: 'qr', data: RIGHT }]);
    expect(await readInvoiceFromImage('x')).toEqual({ kind: 'none', rightOnly: true });
  });
  it('讀不到或讀取失敗：改走收據辨識', async () => {
    mockScanFromURL.mockResolvedValueOnce([]);
    expect(await readInvoiceFromImage('x')).toEqual({ kind: 'none', rightOnly: false });
    mockScanFromURL.mockRejectedValueOnce(new Error('decode failed'));
    expect(await readInvoiceFromImage('x')).toEqual({ kind: 'none', rightOnly: false });
  });
});

describe('車輛保養收據照片（#79）', () => {
  function device() {
    const m = emptyMaterialized();
    let seq = 0;
    let t = 1_763_000_000_000;
    const clock = new HlcClock('d', undefined, () => (t += 10));
    return {
      get s(): SyncState { return { entities: m.entities }; },
      run<T extends Mutation | string | null>(mu: T): Exclude<T, string | null> {
        if (typeof mu === 'string') throw new Error(mu);
        if (!mu) throw new Error('no mutation');
        (mu as Mutation).ops.forEach((d, i) => applyOp(m, { ...d, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
        return mu as Exclude<T, string | null>;
      },
    };
  }
  const today = '2026-11-17';
  const car = (d: ReturnType<typeof device>) => {
    const { ids } = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: 2022, plate: 'abc-1234', kind: 'Gasoline', odometer: 48210, inspectionDue: null, shared: true }, today, [{ name: '機油', everyKm: 5000, everyMonths: 6 }]));
    return () => vehicleById(d.s, ids!.id) as VehicleRow;
  };

  it('補登保養帶收據照片：有金額、沒金額都把雜湊寫進紀錄', () => {
    const d = device();
    const v = car(d);
    const oil = serviceItemsOf(d.s, v().id)[0];
    d.run(mutations.logService(d.s, v(), { date: '2026-11-10', itemIds: [oil.id], odometer: null, amount: null, note: '', photo: 'hash-a' }, 'm', today));
    d.run(mutations.logService(d.s, v(), { date: today, itemIds: [oil.id], odometer: 48600, amount: 1500, note: '', photo: 'hash-b' }, 'm', today));
    expect(recordsOf(d.s, v().id).map((r) => r.photo)).toEqual(['hash-b', 'hash-a']);
  });
  it('一般紀錄：沒選照片不多寫欄位；編輯時換照片才寫入', () => {
    const d = device();
    const v = car(d);
    const fields = { type: 'Parking' as const, date: today, odometer: null, amount: 800, liters: null, fullTank: false, note: '月租', isRegularService: false };
    const m = d.run(mutations.addRecord(v(), fields, 'm'));
    expect(m.ops[0].fields).not.toHaveProperty('photo');
    const rec = recordsOf(d.s, v().id)[0];
    const same = mutations.updateRecord(v(), rec, { ...fields, photo: null }) as Mutation;
    expect(same.ops[0].fields).not.toHaveProperty('photo');
    d.run(mutations.updateRecord(v(), rec, { ...fields, photo: 'hash-c' }));
    expect(recordsOf(d.s, v().id)[0].photo).toBe('hash-c');
  });
});
