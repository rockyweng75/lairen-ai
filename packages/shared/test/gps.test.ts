import { describe, expect, it } from 'vitest';
import {
  applyFailure, applyFix, disableGps, distanceKm, GPS_INITIAL, GPS_LOCATION_ID, gpsStatusText, nearestDistrict, normalizeGps, roundPoint, shouldLocate, withGpsLocation, withoutGpsLocation, type GpsState,
} from '../src/life/gps';
import { districtId, findDistrict } from '../src/life/districts';
import { forecastUrl } from '../src/life/weather';

const MIN = 60_000;
const DAAN = { lat: 25.0339, lon: 121.5438 }; // 大安區附近
const on: GpsState = { enabled: true, asked: true };

describe('天氣目前位置（#92）', () => {
  it('最近的鄉鎮區（在手機上算）', () => {
    expect(districtId(nearestDistrict(DAAN))).toBe('臺北市大安區');
    expect(districtId(nearestDistrict({ lat: 22.627, lon: 120.301 }))).toBe('高雄市新興區');
    expect(districtId(nearestDistrict({ lat: 23.98, lon: 121.61 }))).toBe('花蓮縣花蓮市');
  });

  it('距離與四捨五入', () => {
    expect(distanceKm({ lat: 25, lon: 121.5 }, { lat: 25.03, lon: 121.5 })).toBeCloseTo(3.34, 1);
    expect(roundPoint({ lat: 25.033964, lon: 121.543872 })).toEqual({ lat: 25.034, lon: 121.544 });
    expect(roundPoint({ lat: 25.033964, lon: 121.543872 }, 2)).toEqual({ lat: 25.03, lon: 121.54 });
  });

  it('送給天氣服務的是鄉鎮區中心點，不是裝置座標', () => {
    const s = applyFix(on, { lat: 25.033964, lon: 121.543872 }, 0);
    const d = findDistrict(s.district!)!;
    const url = forecastUrl(d.lat, d.lon);
    expect(url).toContain('latitude=25.03');
    expect(url).toContain('longitude=121.54');
    expect(url).not.toMatch(/25\.033|121\.543|25\.034|121\.544/);
  });

  it('30 分鐘規則；關閉時不定位；失敗後 5 分鐘內不重試', () => {
    expect(shouldLocate(GPS_INITIAL, 0)).toBe(false);
    expect(shouldLocate(on, 0)).toBe(true);
    const s = applyFix(on, DAAN, 0);
    expect(shouldLocate(s, 29 * MIN)).toBe(false);
    expect(shouldLocate(s, 31 * MIN)).toBe(true);
    const f = applyFailure(s, 'timeout', 31 * MIN);
    expect(shouldLocate(f, 33 * MIN)).toBe(false);
    expect(shouldLocate(f, 37 * MIN)).toBe(true);
  });

  it('3 公里規則：小移動不換鄉鎮區（不多打 API），超過 3 公里才換', () => {
    let s = applyFix(on, DAAN, 0);
    expect(s.district).toBe('臺北市大安區');
    // 往西 2 公里（最近的變成中正區，但沒超過 3 公里）→ 不換
    s = applyFix(s, { lat: 25.0339, lon: 121.524 }, 40 * MIN);
    expect(s.district).toBe('臺北市大安區');
    expect(s.fix).toEqual({ lat: 25.034, lon: 121.524, at: 40 * MIN });
    // 到信義區以外 5 公里（南港）→ 換
    s = applyFix(s, { lat: 25.05, lon: 121.61 }, 80 * MIN);
    expect(s.district).toBe('臺北市南港區');
    expect(s.anchor).toEqual({ lat: 25.05, lon: 121.61 });
  });

  it('定位失敗或逾時：沿用上次位置並標示；之後成功就清除標示', () => {
    let s = applyFix(on, DAAN, 0);
    s = applyFailure(s, 'timeout', 40 * MIN);
    expect(s.district).toBe('臺北市大安區');
    expect(gpsStatusText(s)).toBe('定位逾時，沿用上次位置');
    expect(gpsStatusText(applyFailure(on, 'denied', 1))).toBe('沒有位置權限，請手動選擇地點');
    s = applyFix(s, DAAN, 80 * MIN);
    expect(gpsStatusText(s)).toBeNull();
    expect(s.failedAt).toBeUndefined();
  });

  it('關閉即刪除已存座標與鄉鎮區', () => {
    const s = applyFix(on, DAAN, 0);
    const off = disableGps();
    expect(off).toEqual({ enabled: false, asked: true });
    expect(JSON.stringify(off)).not.toMatch(/25\.|121\.|大安/);
    expect(normalizeGps({ ...s, enabled: false })).toEqual({ enabled: false, asked: true });
  });

  it('目前位置排第一個、存回設定前拿掉；與手動地點並存', () => {
    const manual = [{ id: 'home', label: '家', district: '新北市板橋區' }];
    const s = applyFix(on, DAAN, 0);
    const list = withGpsLocation(manual, s);
    expect(list.map((l) => l.id)).toEqual([GPS_LOCATION_ID, 'home']);
    expect(list[0]).toEqual({ id: 'gps', label: '目前位置', district: '臺北市大安區' });
    expect(withoutGpsLocation(list)).toEqual(manual);
    expect(withGpsLocation(manual, on)).toEqual(manual); // 還沒定位成功不加
    expect(withGpsLocation(manual, GPS_INITIAL)).toEqual(manual);
  });

  it('正規化：存的座標最多 3 位', () => {
    const n = normalizeGps({ enabled: true, fix: { lat: 25.033964, lon: 121.543872, at: 5 }, district: '臺北市大安區', failure: 'x' });
    expect(n).toEqual({ enabled: true, asked: true, fix: { lat: 25.034, lon: 121.544, at: 5 }, district: '臺北市大安區' });
  });
});
