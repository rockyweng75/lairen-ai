import { addPlace, normalizePlaces, petDiary, petDiaryDay, type PetPlace } from '../src/modules/pet/components/places';

const P = (date: string, district: string, x: Partial<PetPlace> = {}): PetPlace => ({ date, county: '臺北市', district, ...x });

describe('散步日記（issue 202）', () => {
  it('舊資料沒有分鐘、撿球也相容；不合法的數字丟掉', () => {
    const old = { date: '2026-12-01', county: '臺北市', district: '大安區', steps: 100 };
    expect(normalizePlaces([old, P('2026-12-02', '信義區', { minutes: 20, balls: 3 }), P('2026-12-03', '中山區', { balls: -1 }), P('2026-12-03', '中山區', { minutes: 1.5 })]))
      .toEqual([old, P('2026-12-02', '信義區', { minutes: 20, balls: 3 })]);
  });

  it('同一天同一區合併，數字取較大', () => {
    const l = addPlace(addPlace([], P('2026-12-01', '大安區', { steps: 900, minutes: 30 })), P('2026-12-01', '大安區', { steps: 1200, balls: 2 }));
    expect(l).toEqual([P('2026-12-01', '大安區', { steps: 1200, minutes: 30, balls: 2 })]);
  });

  it('同一天多個地方合併成一天，依月份分組（新到舊）', () => {
    const l = [P('2026-12-02', '信義區', { steps: 3000 }), P('2026-12-02', '大安區', { steps: 2000, minutes: 25 }), P('2026-11-30', '中山區')];
    const d = petDiary(l);
    expect(d.map((m) => m.month)).toEqual(['2026-12', '2026-11']);
    expect(d[0].days).toEqual([{ date: '2026-12-02', places: ['大安區', '信義區'], steps: 3000, minutes: 25, balls: 0, stickers: [] }]);
  });

  it('累積 5／10 個鄉鎮區、單日 5000 步給貼紙，只在達成那天', () => {
    const names = Array.from({ length: 10 }, (_, i) => `區${i}`);
    const l = names.map((n, i) => P(`2026-12-${String(i + 1).padStart(2, '0')}`, n, i === 2 ? { steps: 5000 } : {})).reverse();
    expect(petDiaryDay(l, '2026-12-03')!.stickers).toEqual(['steps5000']);
    expect(petDiaryDay(l, '2026-12-05')!.stickers).toEqual(['district5']);
    expect(petDiaryDay(l, '2026-12-06')!.stickers).toEqual([]);
    expect(petDiaryDay(l, '2026-12-10')!.stickers).toEqual(['district10']);
    // 再去已走過的地方不重複計
    expect(petDiaryDay([P('2026-12-11', '區0'), ...l], '2026-12-11')!.stickers).toEqual([]);
    expect(petDiaryDay(l, '2026-12-31')).toBeNull();
  });
});
