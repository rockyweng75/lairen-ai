import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { redirectSystemPath } from '../src/app/+native-intent';
import { cardEffects, confirmCard, shoppingCard } from '../src/data/assistant';
import { mutations, type Mutation } from '../src/data/mutations';
import { liveRows, type SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const today = '2026-11-28';
const go = (path: string) => redirectSystemPath({ path, initial: true });

describe('＃110 系統連結轉成 /ask?link=', () => {
  it('連結指令交給 /ask 解析；一般畫面與桌面小工具照舊', () => {
    expect(go('lairen://record?text=午餐 120')).toBe(`/ask?link=${encodeURIComponent('/record?text=午餐 120')}`);
    expect(go('/add-shopping?item=x')).toBe(`/ask?link=${encodeURIComponent('/add-shopping?item=x')}`);
    expect(go('/open/ledger')).toBe(`/ask?link=${encodeURIComponent('/open/ledger')}`);
    expect(go('/life/oil')).toBe(`/ask?link=${encodeURIComponent('/life/oil')}`);
    expect(go('/ask?action=photo')).toBe('/ask?action=photo');
    expect(go('/life')).toBe('/life');
    expect(go('/due?filter=expiry')).toBe('/due?filter=expiry');
    expect(go('lairen://dataUrl=abc')).toBe('/home');
    // 惡意參數也交給 /ask，由解析拒絕並顯示「已拒絕」
    expect(go('/ask?apiKey=x')).toMatch(/^\/ask\?link=/);
  });
});

describe('＃110 加入採購確認卡', () => {
  it('比對家裡物品、確認後才加入；已在清單時擋下', () => {
    const d = device();
    d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: undefined }));
    const card = shoppingCard(d.s, '衛生紙', 2, '串', today);
    expect(card.fields).toMatchObject({ item: '衛生紙', quantity: '2', unit: '串' });
    expect(cardEffects(d.s, card)).toEqual(['加入採購清單「衛生紙」2 串']);
    expect(liveRows(d.s, 'shopping')).toHaveLength(0);
    const ok = confirmCard(d.s, card, 'm');
    if ('error' in ok) throw new Error(ok.error);
    d.run(ok.mutation);
    expect(liveRows<{ name: string; quantity: number }>(d.s, 'shopping')).toMatchObject([{ name: '衛生紙', quantity: 2 }]);
    expect(confirmCard(d.s, card, 'm')).toMatchObject({ field: 'item', error: '「衛生紙」已在採購清單' });
    const free = shoppingCard(d.s, '燈泡', null, null, today);
    expect(cardEffects(d.s, free)[0]).toContain('家裡沒有登記');
  });
});

it('＃110 長按圖示捷徑：記一筆、加入採購、問來人、拍照記帳', () => {
  const app = require('../app.json');
  const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === './plugins/withAppShortcuts');
  expect(plugin[1].shortcuts.map((s: { label: string }) => s.label)).toEqual(['記一筆', '加入採購', '問來人', '拍照記帳']);
});
