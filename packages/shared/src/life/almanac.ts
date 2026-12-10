/**
 * 節氣與農民曆（#64 §3）：全部在手機上計算，不連網。
 * - 二十四節氣：太陽視黃經每 15° 一個（Meeus 低精度公式，誤差約 15 分鐘內），換成台北日期
 * - 干支：年依農曆年；日以 1949-10-01＝甲子日推算
 * - 宜忌：依建除十二神簡表（月建取當月「節」），僅供參考，可在設定關閉
 * - 傳統節日倒數：農曆節日用 lunar.ts 換算；清明、冬至用節氣
 */
import { lunarLabel, lunarToSolar, solarToLunar } from '../lunar';
import { addDays } from '../stock';

export const SOLAR_TERMS = ['小寒', '大寒', '立春', '雨水', '驚蟄', '春分', '清明', '穀雨', '立夏', '小滿', '芒種', '夏至', '小暑', '大暑', '立秋', '處暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至'] as const;
export type SolarTermName = (typeof SOLAR_TERMS)[number];

const RAD = Math.PI / 180;
const norm360 = (x: number) => ((x % 360) + 360) % 360;
const jdOf = (ms: number) => ms / 86400000 + 2440587.5;
const msOf = (jd: number) => (jd - 2440587.5) * 86400000;

/** 太陽視黃經（度）；Meeus《天文演算法》第 25 章低精度公式 */
export function sunLongitude(jd: number): number {
  const T = (jd - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * RAD;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const omega = (125.04 - 1934.136 * T) * RAD;
  return norm360(L0 + C - 0.00569 - 0.00478 * Math.sin(omega));
}

const taipeiDate = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);

/** 某年的二十四節氣（小寒到冬至，台北日期與時刻 ms） */
export function solarTermsOf(year: number): Array<{ name: SolarTermName; date: string; at: number }> {
  return SOLAR_TERMS.map((name, k) => {
    const target = norm360(285 + 15 * k);
    let jd = jdOf(Date.UTC(year, 0, 6)) + k * 15.22;
    for (let i = 0; i < 60; i++) {
      const diff = ((target - sunLongitude(jd) + 540) % 360) - 180;
      jd += (diff / 360) * 365.2422;
      if (Math.abs(diff) < 1e-7) break;
    }
    const at = Math.round(msOf(jd));
    return { name, date: taipeiDate(at), at };
  });
}

const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const ZODIAC = '鼠牛虎兔龍蛇馬羊猴雞狗豬';
const ganzhi = (i: number) => `${STEMS[((i % 10) + 10) % 10]}${BRANCHES[((i % 12) + 12) % 12]}`;

/** 農曆年的干支與生肖 */
export function yearGanzhi(lunarYear: number): { name: string; zodiac: string } {
  const i = (((lunarYear - 4) % 60) + 60) % 60;
  return { name: ganzhi(i), zodiac: ZODIAC[i % 12] };
}
/** 日干支序（0＝甲子）；1949-10-01 為甲子日 */
export function dayGanzhiIndex(date: string): number {
  const d = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse('1949-10-01T00:00:00Z')) / 86400000);
  return ((d % 60) + 60) % 60;
}
export const dayGanzhi = (date: string) => ganzhi(dayGanzhiIndex(date));

/** 建除十二神與宜忌簡表 */
export const OFFICERS = ['建', '除', '滿', '平', '定', '執', '破', '危', '成', '收', '開', '閉'] as const;
const YI_JI: Record<(typeof OFFICERS)[number], { yi: string[]; ji: string[] }> = {
  建: { yi: ['出行', '上任', '求財'], ji: ['動土', '開倉'] },
  除: { yi: ['掃除', '沐浴', '治病'], ji: ['嫁娶', '出行'] },
  滿: { yi: ['祭祀', '祈福', '開市'], ji: ['動土', '栽種'] },
  平: { yi: ['修造', '塗泥', '平整道路'], ji: ['開渠', '栽種'] },
  定: { yi: ['嫁娶', '訂約', '交易'], ji: ['訴訟', '出行'] },
  執: { yi: ['捕捉', '建屋', '栽種'], ji: ['開市', '搬家', '出行'] },
  破: { yi: ['拆卸', '治病'], ji: ['嫁娶', '開市', '簽約'] },
  危: { yi: ['祭祀', '安床'], ji: ['登高', '行船', '出行'] },
  成: { yi: ['開市', '嫁娶', '入學', '搬家'], ji: ['訴訟'] },
  收: { yi: ['收帳', '納財', '入倉'], ji: ['出行', '安葬'] },
  開: { yi: ['開市', '開工', '嫁娶', '求職'], ji: ['安葬', '動土'] },
  閉: { yi: ['築堤', '收藏', '安葬'], ji: ['開市', '出行', '治病'] },
};

/** 當天之前最近的「節」（立春、驚蟄…，節氣表的偶數序）決定月建地支 */
function monthBranch(date: string): number {
  const y = Number(date.slice(0, 4));
  const jie = [...solarTermsOf(y - 1), ...solarTermsOf(y)].map((t, i) => ({ ...t, k: i % 24 })).filter((t) => t.k % 2 === 0 && t.date <= date);
  const last = jie[jie.length - 1];
  // 小寒（k=0）→ 丑（1）、立春（k=2）→ 寅（2）…
  return (last.k / 2 + 1) % 12;
}
export function dayOfficer(date: string): { officer: (typeof OFFICERS)[number]; yi: string[]; ji: string[] } {
  const officer = OFFICERS[(dayGanzhiIndex(date) % 12 - monthBranch(date) + 24) % 12];
  return { officer, ...YI_JI[officer] };
}

/** 傳統節日（台灣常用） */
export const FESTIVALS = ['春節', '元宵', '清明', '端午', '七夕', '中元', '中秋', '重陽', '冬至', '除夕'] as const;
export type FestivalName = (typeof FESTIVALS)[number];
const LUNAR_FEST: Array<[FestivalName, number, number]> = [['春節', 1, 1], ['元宵', 1, 15], ['端午', 5, 5], ['七夕', 7, 7], ['中元', 7, 15], ['中秋', 8, 15], ['重陽', 9, 9]];

/** 某個農曆年的節日日期（清明、冬至取同一西元年；除夕＝下一個春節前一天） */
export function festivalsOfLunarYear(y: number): Array<{ name: FestivalName; date: string }> {
  const out: Array<{ name: FestivalName; date: string }> = [];
  for (const [name, m, d] of LUNAR_FEST) { const s = lunarToSolar(y, m, d); if (s) out.push({ name, date: s }); }
  const terms = solarTermsOf(y);
  out.push({ name: '清明', date: terms[6].date }, { name: '冬至', date: terms[23].date });
  const next = lunarToSolar(y + 1, 1, 1);
  if (next) out.push({ name: '除夕', date: addDays(next, -1) });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** 今天起接下來的節日（含今天），附倒數天數 */
export function upcomingFestivals(today: string, n = 3): Array<{ name: FestivalName; date: string; days: number }> {
  const ly = solarToLunar(today)?.year ?? Number(today.slice(0, 4));
  const seen = new Set<string>();
  return [...festivalsOfLunarYear(ly - 1), ...festivalsOfLunarYear(ly), ...festivalsOfLunarYear(ly + 1)]
    .filter((f) => f.date >= today && !seen.has(`${f.name}:${f.date}`) && seen.add(`${f.name}:${f.date}`))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, n)
    .map((f) => ({ ...f, days: daysBetween(today, f.date) }));
}
/** 去年同一個節日的日期（節日採購建議用） */
export function lastYearFestival(name: FestivalName, date: string): string | null {
  const y = Number(date.slice(0, 4));
  const all = [...festivalsOfLunarYear(y - 2), ...festivalsOfLunarYear(y - 1)].filter((f) => f.name === name && f.date < addDays(date, -300));
  return all.length ? all[all.length - 1].date : null;
}

export interface AlmanacDay {
  date: string;
  lunar: string;
  year: { name: string; zodiac: string };
  day: string;
  /** 今天剛好是節氣 */
  termToday: SolarTermName | null;
  current: { name: SolarTermName; date: string };
  next: { name: SolarTermName; date: string; days: number };
  officer: (typeof OFFICERS)[number];
  yi: string[];
  ji: string[];
}
/** 農民曆一天的內容；超出農曆資料範圍回 null */
export function almanacOf(date: string): AlmanacDay | null {
  const l = solarToLunar(date);
  if (!l) return null;
  const y = Number(date.slice(0, 4));
  const terms = [...solarTermsOf(y - 1), ...solarTermsOf(y), ...solarTermsOf(y + 1)];
  const past = terms.filter((t) => t.date <= date);
  const cur = past[past.length - 1];
  const nxt = terms.find((t) => t.date > date)!;
  const o = dayOfficer(date);
  return {
    date, lunar: lunarLabel(l.month, l.day, l.leap), year: yearGanzhi(l.year), day: dayGanzhi(date),
    termToday: cur.date === date ? cur.name : null, current: { name: cur.name, date: cur.date },
    next: { name: nxt.name, date: nxt.date, days: daysBetween(date, nxt.date) }, ...o,
  };
}
