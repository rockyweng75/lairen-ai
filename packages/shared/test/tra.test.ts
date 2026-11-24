import { describe, expect, it } from 'vitest';
import { searchStations, stationName, TRA_COUNTIES, TRA_STATIONS } from '../src';

describe('台鐵車站清單（內建，來源：官方車站基本資料集）', () => {
  it('244 站、代碼不重複、每站都有縣市', () => {
    expect(TRA_STATIONS).toHaveLength(244);
    expect(new Set(TRA_STATIONS.map((s) => s.id)).size).toBe(244);
    expect(TRA_STATIONS.every((s) => s.county && TRA_COUNTIES.includes(s.county))).toBe(true);
  });
  it('站碼正確（南港 0980、松山 0990；舊版把 0990 標成南港）', () => {
    expect(stationName('TRA', '0980')).toBe('南港');
    expect(stationName('TRA', '0990')).toBe('松山');
    expect(stationName('TRA', '1000')).toBe('臺北');
    expect(stationName('TRA', '1210')).toBe('新竹');
  });
  it('搜尋站名台／臺不分，完全相同的排第一；不含虛擬站', () => {
    expect(searchStations('TRA', '台北').map((s) => s.name)).toEqual(['臺北']);
    expect(searchStations('TRA', '汐止')[0]).toMatchObject({ name: '汐止', county: '新北市' });
    expect(searchStations('TRA', '中')[0].name.includes('中')).toBe(true);
    expect(searchStations('TRA', ' ')).toEqual([]);
    expect(searchStations('THSR', '台中')).toEqual([{ id: '1040', name: '台中' }]);
  });
});
