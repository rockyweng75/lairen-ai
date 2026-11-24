import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  affected, aqiLevel, calendarCsvUrl, calendarYearsDue, checkPeriod, claimReminderDue, claimWindow, createLifeFetcher, currentAir, dailyAqi, drawDateOf, drawFetchDue,
  fetchSuspension, latestDrawnPeriod, lifeTips, longHolidays, makeupWorkdays, matchInvoice, matchRecalls, memoryLifeStore, normalizeName, parseAirQuality,
  parseCalendarCsv, parseDrawText, parseForecast, parseInvoiceRss, parseRecalls, parseSuspension, periodFromTitle, periodOf, refreshLife, statusOf,
  suspensionHash, suspensionPush, suspensionTtl, taipeiDate, type InvoiceDraw, type LifeFetch, type LifeSettings,
} from '../src';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures/life', n), 'utf8');
const ms = (s: string) => Date.parse(`${s}:00+08:00`);

describe('發票對獎', () => {
  const draw: InvoiceDraw = { period: '11507', special: '12345678', grand: '87654321', first: ['11112222', '33334444', '55556666'], extraSixth: ['706', '574'] };
  it('各獎項：特別獎、特獎、頭獎全中；二～六獎末 7～3 碼；增開六獎', () => {
    const p = (no: string) => matchInvoice(no, draw);
    expect(p('AB-12345678')).toEqual({ prize: 'special', amount: 10_000_000 });
    expect(p('ab87654321')).toEqual({ prize: 'grand', amount: 2_000_000 });
    expect(p('CD33334444')).toEqual({ prize: 'first', amount: 200_000 });
    expect(p('CD03334444')).toEqual({ prize: 'second', amount: 40_000 });
    expect(p('CD00334444')).toMatchObject({ prize: 'third' });
    expect(p('CD00034444')).toMatchObject({ prize: 'fourth' });
    expect(p('CD00004444')).toMatchObject({ prize: 'fifth', amount: 1_000 });
    expect(p('CD00000444')).toMatchObject({ prize: 'sixth', amount: 200 });
    expect(p('CD99999706')).toMatchObject({ prize: 'extraSixth', amount: 200 });
  });
  it('邊界：末 2 碼不算；特別獎只差 1 碼不中、但末碼可能中六獎以下；號碼不足 8 碼不比對', () => {
    expect(matchInvoice('CD00000044', draw)).toBeNull();
    expect(matchInvoice('CD12345679', draw)).toBeNull();
    expect(matchInvoice('CD12345222', draw)).toMatchObject({ prize: 'sixth' });
    expect(matchInvoice('AB-1234', draw)).toBeNull();
  });
  it('期別、開獎日、領獎期間（含 11–12 月跨年）', () => {
    expect(periodOf('2026-08-12')).toBe('11507');
    expect(periodOf('2026-07-30')).toBe('11507');
    expect(drawDateOf('11507')).toBe('2026-09-25');
    expect(claimWindow('11507')).toEqual({ from: '2026-10-06', to: '2027-01-05' });
    expect(drawDateOf('11511')).toBe('2027-01-25');
    expect(claimWindow('11511')).toEqual({ from: '2027-02-06', to: '2027-05-05' });
    expect(claimWindow('10507')).toEqual({ from: '2016-10-06', to: '2017-01-05' }); // 財政部頁面：105/10/06–106/01/05
  });
  it('最近已開獎的期別：單數月 25 日 13:30 後才算', () => {
    expect(latestDrawnPeriod(ms('2026-11-19T12:00'))).toBe('11507');
    expect(latestDrawnPeriod(ms('2026-11-25T13:29'))).toBe('11507');
    expect(latestDrawnPeriod(ms('2026-11-25T13:30'))).toBe('11509');
    expect(latestDrawnPeriod(ms('2027-01-10T08:00'))).toBe('11509');
    expect(latestDrawnPeriod(ms('2027-02-01T08:00'))).toBe('11511');
  });
  it('抓取時程：開獎日下午後抓一次、拿到就不再抓；沒抓到隔天補抓；每期最多 2 次', () => {
    const log = (attempts: string[], got: string[] = []) => ({ attempts: attempts.map(ms), got });
    expect(drawFetchDue(ms('2026-11-25T13:00'), log([], ['11507']))).toBe(false);
    expect(drawFetchDue(ms('2026-11-25T14:00'), log([], ['11507']))).toBe(true);
    expect(drawFetchDue(ms('2026-11-25T20:00'), log(['2026-11-25T14:00'], ['11507']))).toBe(false);
    expect(drawFetchDue(ms('2026-11-26T08:00'), log(['2026-11-25T14:00'], ['11507']))).toBe(true);
    expect(drawFetchDue(ms('2026-12-10T08:00'), log(['2026-11-25T14:00', '2026-11-26T08:00'], ['11507']))).toBe(false);
    expect(drawFetchDue(ms('2026-12-10T08:00'), log(['2026-11-25T14:00'], ['11507', '11509']))).toBe(false);
  });
  it('解析 RSS（CDATA 與跳脫的 HTML 都可）；期別標題', () => {
    const d = parseInvoiceRss(fx('invoice.xml'));
    expect(d.map((x) => x.period)).toEqual(['11507', '11505']);
    expect(d[0]).toEqual(draw);
    expect(d[1]).toMatchObject({ special: '20048019', grand: '02142605', first: ['21240109', '78323535', '18549847'], extraSixth: ['352'] });
    expect(periodFromTitle('115年07~08月')).toBe('11507');
    expect(periodFromTitle('115年08月、09月')).toBeNull();
    // 網頁表格的純文字也可解析
    expect(parseDrawText('特別獎 91909013 1,000萬元 特獎 95976127 頭獎 54845444、41876525、86331065 二獎 … 增開六獎 352、672、731、214', '10507').extraSixth).toEqual(['352', '672', '731', '214']);
    expect(() => parseInvoiceRss('<rss></rss>')).toThrow();
  });
  it('只對手機上的發票、同一期；中獎依金額排序；領獎期限前 14 天提醒', () => {
    const r = checkPeriod(draw, [
      { id: 'a', number: 'AB00000444', date: '2026-08-12' }, { id: 'b', number: 'CD00004444', date: '2026-07-30' },
      { id: 'c', number: 'EF12345678', date: '2026-09-01' }, { id: 'd', number: 'GH11110000', date: '2026-08-01' },
    ]);
    expect(r.checked).toBe(3);
    expect(r.wins.map((w) => `${w.id}:${w.prize}`)).toEqual(['b:fifth', 'a:sixth']);
    expect(r.total).toBe(1200);
    expect(claimReminderDue('11507', '2026-12-21')).toBe(false);
    expect(claimReminderDue('11507', '2026-12-22')).toBe(true);
    expect(claimReminderDue('11507', '2027-01-06')).toBe(false);
  });
});

describe('停班停課', () => {
  it('解析全部縣市、狀態、排序（停班停課 → 部分區域 → 停課 → 照常）、更新時間', () => {
    const s = parseSuspension(fx('dgpa-nds-active.html'));
    expect(s.active).toBe(true);
    expect(s.updatedAt).toBe('2026/09/30 20:10:31');
    expect(s.entries.map((e) => `${e.county}:${e.status}`)).toEqual([
      '基隆市:stop', '臺北市:stop', '新北市:stop', '新竹縣:partial', '宜蘭縣:partial', '花蓮縣:school', '臺中市:normal', '高雄市:normal',
    ]);
    expect(s.entries.find((e) => e.county === '宜蘭縣')!.text).toBe('南澳鄉、大同鄉明天停止上班、停止上課，其餘地區照常上班、照常上課。');
    expect(affected(s)).toHaveLength(6);
  });
  it('沒有公告', () => {
    expect(parseSuspension(fx('dgpa-nds-none.html'))).toEqual({ active: false, updatedAt: '2026/11/19 08:00:00', entries: [] });
  });
  it('狀態判斷', () => {
    expect(statusOf('今天停止上班、停止上課。')).toBe('stop');
    expect(statusOf('今天照常上班、照常上課。')).toBe('normal');
    expect(statusOf('今天照常上班、停止上課。')).toBe('school');
    expect(statusOf('信義區、文山區停止上班上課。')).toBe('partial');
  });
  it('有公告時 30 分鐘、沒公告 6 小時；內容未變不重複推播', () => {
    const s = parseSuspension(fx('dgpa-nds-active.html'));
    expect(suspensionTtl(s)).toBe(30 * 60_000);
    expect(suspensionTtl(parseSuspension(fx('dgpa-nds-none.html')))).toBe(6 * 3600_000);
    const p = suspensionPush(s, null)!;
    expect(p.title).toBe('停班停課公告・6 縣市');
    expect(p.body).toBe('基隆市停班停課、臺北市停班停課、新北市停班停課、新竹縣部分區域…');
    expect(suspensionPush(s, suspensionHash(s))).toBeNull();
    const changed = { ...s, entries: [...s.entries, { county: '桃園市', text: '明天停止上班、停止上課。', status: 'stop' as const }] };
    expect(suspensionPush(changed, suspensionHash(s))).not.toBeNull();
    expect(suspensionPush(parseSuspension(fx('dgpa-nds-none.html')), null)).toBeNull();
  });
  it('開 App 時查：沒公告 6 小時內不重送；有公告切成 30 分鐘', async () => {
    let t = ms('2026-09-30T08:00');
    let page = fx('dgpa-nds-none.html');
    let n = 0;
    const fetch: LifeFetch = async () => { n++; return { status: 200, headers: { get: () => null }, text: async () => page }; };
    const f = createLifeFetcher({ fetch, store: memoryLifeStore(), now: () => t });
    await fetchSuspension(f);
    t += 5 * 3600_000; await fetchSuspension(f);
    expect(n).toBe(1);
    t += 3600_000; page = fx('dgpa-nds-active.html'); await fetchSuspension(f);
    expect(n).toBe(2);
    t += 29 * 60_000; await fetchSuspension(f);
    t += 60_000; await fetchSuspension(f);
    expect(n).toBe(3);
  });
});

describe('辦公日曆', () => {
  const days = parseCalendarCsv(fx('dgpa-calendar-115.csv'));
  it('解析 CSV（含 BOM、依欄位位置）、找出當年度 CSV 網址（排除 Google 版）', () => {
    expect(days).toHaveLength(365);
    expect(days[0]).toEqual({ date: '2026-01-01', holiday: true, note: '開國紀念日' });
    expect(calendarCsvUrl(fx('datagov-14718.json'), 2026)).toContain('115.csv&nfix');
    expect(calendarCsvUrl(fx('datagov-14718.json'), 2027)).toBeNull();
  });
  it('連假（3 天以上，含週末）與補班', () => {
    const long = longHolidays(days);
    expect(long.map((h) => `${h.from}~${h.to}:${h.days}:${h.name}`)).toEqual(['2026-02-14~2026-02-22:9:小年夜', '2026-10-09~2026-10-11:3:國慶日補假', '2026-12-25~2026-12-27:3:行憲紀念日']);
    expect(makeupWorkdays(days).map((d) => d.date)).toEqual(['2026-02-07']);
  });
  it('一年抓一次；11 月起補抓明年；每年度最多 2 次、間隔 7 天', () => {
    expect(calendarYearsDue(ms('2026-03-01T08:00'), [2026], { attempts: {} })).toEqual([]);
    expect(calendarYearsDue(ms('2026-11-02T08:00'), [2026], { attempts: {} })).toEqual([2027]);
    expect(calendarYearsDue(ms('2026-11-05T08:00'), [2026], { attempts: { 2027: [ms('2026-11-02T08:00')] } })).toEqual([]);
    expect(calendarYearsDue(ms('2026-11-10T08:00'), [2026], { attempts: { 2027: [ms('2026-11-02T08:00')] } })).toEqual([2027]);
    expect(calendarYearsDue(ms('2026-12-30T08:00'), [2026], { attempts: { 2027: [1, 2] } })).toEqual([]);
  });
  it('連假提示：14 天內的連假，列出期間的安排', () => {
    const tips = lifeTips({ forecast: null, today: '2026-10-01', events: [{ id: 'p', kind: 'shopping', title: '採購', date: '2026-10-10' }], items: [], holidays: longHolidays(days) });
    expect(tips).toEqual([expect.objectContaining({ kind: 'holiday', title: '10/09–10/11 連假（3 天）', body: '連假期間有 1 個安排：採購' })]);
    expect(lifeTips({ forecast: null, today: '2026-09-20', events: [], items: [], holidays: longHolidays(days) })).toEqual([]);
  });
});

describe('食品回收比對（只在手機上）', () => {
  const notices = parseRecalls(fx('fda-recall-62.json'));
  it('解析標題、日期（含民國年）、連結', () => {
    expect(notices.map((n) => n.date)).toEqual(['2026-11-18', '2026-11-17', '2026-11-16']);
    expect(notices[0].url).toContain('fda.gov.tw');
    expect(notices[1].url).toBeNull();
  });
  it('名稱 3 字以上或條碼才比對；「米」不會配到米果；不是這個會記住', () => {
    const items = [{ id: 'i1', name: '燕麥片' }, { id: 'i2', name: '米' }, { id: 'i3', name: '玉米粒' }, { id: 'i4', name: '鮮奶', barcodes: ['4710000123456'] }];
    const hits = matchRecalls(notices, items);
    expect(hits.map((h) => `${h.itemName}:${h.by}`)).toEqual(['燕麥片:name', '鮮奶:barcode', '玉米粒:name']);
    const ignored = new Set([`${notices[2].id}:i3`]);
    expect(matchRecalls(notices, items, ignored).map((h) => h.itemName)).toEqual(['燕麥片', '鮮奶']);
    expect(normalizeName('ＡＢＣ 燕麥片！')).toBe('abc燕麥片');
  });
});

describe('空氣品質', () => {
  const a = parseAirQuality(fx('open-meteo-air.json'));
  it('解析、目前 AQI、每日白天最高、等級', () => {
    expect(currentAir(a, ms('2026-11-19T08:30'))!.aqi).toBe(45);
    expect(dailyAqi(a).map((d) => d.max)).toEqual([55, 130, 140, 150, 70]);
    expect(aqiLevel(45)).toEqual({ label: '良好', bad: false });
    expect(aqiLevel(130)).toEqual({ label: '對敏感族群不健康', bad: true });
  });
  it('空品差 → 不建議曬衣；連續 3 天 → 口罩存量；空品差的日子不建議曬棉被', () => {
    const f = parseForecast(fx('open-meteo-forecast.json'));
    const tips = lifeTips({ forecast: f, today: '2026-11-20', events: [], items: [], air: a });
    expect(tips.find((x) => x.kind === 'air')!.title).toBe('今天空品不佳（AQI 130）');
    expect(tips.find((x) => x.kind === 'mask')!.action).toMatchObject({ type: 'addShopping', items: [{ name: '口罩', itemId: null }] });
    // 11/22 原本適合曬棉被，但空品差 → 不建議
    expect(tips.some((x) => x.kind === 'quilt' && x.id === 'quilt:2026-11-22')).toBe(false);
  });
});

describe('請求次數（假時鐘模擬兩個月，含一次三天颱風）', () => {
  it('各來源在預算內並列出數字', async () => {
    let t = ms('2026-09-01T00:00');
    let typhoon = false;
    const counts: Record<string, number> = {};
    const fetch: LifeFetch = async (url) => {
      const k = url.includes('air-quality') ? 'air' : url.includes('open-meteo') ? 'weather' : url.includes('invoice') ? 'invoice' : url.includes('data.gov.tw') ? 'calendarMeta' : url.includes('FileConversion') ? 'calendarCsv' : url.includes('fda') ? 'recall' : url.includes('dgpa') ? 'suspension' : url.includes('Historical') ? 'oilHistory' : url.includes('cpc') ? 'oil' : url.includes('TRA') ? 'tra' : 'other';
      const day = taipeiDate(t);
      counts[`${k}`] = (counts[k] ?? 0) + 1;
      counts[`${k}@${day}`] = (counts[`${k}@${day}`] ?? 0) + 1;
      const body = k === 'air' ? fx('open-meteo-air.json') : k === 'weather' ? fx('open-meteo-forecast.json') : k === 'invoice' ? fx('invoice.xml') : k === 'calendarMeta' ? fx('datagov-14718.json')
        : k === 'calendarCsv' ? fx('dgpa-calendar-115.csv') : k === 'recall' ? fx('fda-recall-62.json') : k === 'suspension' ? fx(typhoon ? 'dgpa-nds-active.html' : 'dgpa-nds-none.html') : k === 'oil' ? fx('cpc-sixtypeoillistprice.json') : k === 'oilHistory' ? fx(url.endsWith('prodid=4') ? 'cpc-history-diesel.xml' : 'cpc-history-95.xml') : '{}';
      return { status: 200, headers: { get: () => null }, text: async () => body };
    };
    const f = createLifeFetcher({ fetch, store: memoryLifeStore(), now: () => t });
    const settings: LifeSettings = { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [], buses: [], fuel: '95' };
    const days = 61;
    const perDay: Array<Record<string, number>> = [];
    for (let d = 0; d < days; d++) {
      const date = taipeiDate(t);
      typhoon = date >= '2026-09-28' && date <= '2026-09-30';
      // 平常每天開 App 5 次；颱風期間每 15 分鐘開一次（08:00–22:00）
      const opens = typhoon ? Array.from({ length: 57 }, (_, i) => `${String(8 + Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`) : ['07:30', '12:10', '14:00', '18:00', '22:30'];
      for (const hm of opens) { t = ms(`${date}T${hm}`); await refreshLife(f, settings, {}, t); }
      const row: Record<string, number> = {};
      for (const k of ['weather', 'air', 'suspension', 'recall', 'invoice', 'calendarMeta', 'calendarCsv', 'oil']) row[k] = counts[`${k}@${date}`] ?? 0;
      perDay.push(row);
      t = ms(`${date}T23:59`) + 60_000;
    }
    const total = (k: string) => counts[k] ?? 0;
    console.log('兩個月總請求', JSON.stringify({ weather: total('weather'), air: total('air'), suspension: total('suspension'), recall: total('recall'), invoice: total('invoice'), calendar: total('calendarMeta') + total('calendarCsv'), oil: total('oil') }));
    console.log('颱風三天停班課', perDay.slice(27, 30).map((r) => r.suspension).join('、'), '／平常每天', perDay[0].suspension);
    for (const r of perDay) {
      expect(r.recall).toBeLessThanOrEqual(1);
      expect(r.air).toBeLessThanOrEqual(24);
      expect(r.weather).toBeLessThanOrEqual(24);
    }
    // 停班課：沒公告時 ≤ 4／天；公告期間 ≤ 48／天
    for (const [i, r] of perDay.entries()) expect(r.suspension).toBeLessThanOrEqual(i >= 27 && i <= 29 ? 48 : 4);
    expect(perDay[28].suspension).toBeGreaterThan(4);
    // 發票：9/25 與 11/25 各期 ≤ 2（拿到一次就不再抓）；行事曆：今年 1 次（詮釋資料＋CSV）
    expect(total('invoice')).toBeLessThanOrEqual(4);
    expect(total('calendarMeta') + total('calendarCsv')).toBeLessThanOrEqual(4);
    expect(total('oil')).toBeLessThanOrEqual(2 * 9);
    // 歷史牌價只在新安裝時補抓一次（四種油品）
    expect(total('oilHistory')).toBe(4);
  });
});
