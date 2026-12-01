// 產生農曆月份表（#80 紀念日、#64 生活資訊共用）：用 Node 內建 ICU 的農曆（chinese calendar，以 UTC+8 計算，與台灣相同）
// 逐日掃描 1901-02-19（農曆 1901 年正月初一）到 2100 年春節前，記錄每個農曆年的月份大小與閏月。
// 輸出 packages/shared/src/lunarData.ts。用法：node scripts/gen-lunar-table.js
const fs = require('fs');
const path = require('path');

const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
const parts = (ms) => {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { year: Number(p.relatedYear), month: parseInt(p.month, 10), leap: p.month.endsWith('bis'), day: Number(p.day) };
};
const DAY = 86400000;
const START = Date.UTC(1901, 1, 19);
const first = parts(START);
if (first.year !== 1901 || first.month !== 1 || first.day !== 1 || first.leap) throw new Error('起點不是 1901 年正月初一');

const years = [];
let cur = null;
let monthLen = 0;
let monthKey = null;
for (let ms = START; ; ms += DAY) {
  const p = parts(ms);
  const key = `${p.year}:${p.month}:${p.leap}`;
  if (key !== monthKey) {
    if (cur && monthKey) cur.months.push(monthLen);
    if (!cur || p.year !== cur.year) {
      if (cur) years.push(cur);
      if (p.year > 2099) break;
      cur = { year: p.year, months: [], leap: 0 };
    }
    if (p.leap) cur.leap = p.month;
    monthKey = key;
    monthLen = 0;
  }
  monthLen++;
}
// 每年一個數字：位元 0–12＝第 1..13 個月是否 30 天（依實際順序，含閏月）、位元 13–16＝閏幾月（0＝沒有）
const codes = years.map((y) => {
  if (y.months.length !== (y.leap ? 13 : 12)) throw new Error(`${y.year} 月數不對`);
  let n = 0;
  y.months.forEach((len, i) => { if (len === 30) n |= 1 << i; else if (len !== 29) throw new Error(`${y.year} 月長 ${len}`); });
  return n | (y.leap << 13);
});
const out = `/**
 * 農曆月份表（自動產生，勿手改：node scripts/gen-lunar-table.js）
 * 來源：Node 內建 ICU 的農曆（chinese calendar，UTC+8，與台灣中央氣象署相同）。
 * 範圍：農曆 ${years[0].year}–${years[years.length - 1].year} 年；${years[0].year} 年正月初一＝1901-02-19。
 * 每年一個數字：位元 0–12＝第 1..13 個月（依實際順序，含閏月）是否 30 天、位元 13–16＝閏幾月（0＝沒有）。
 */
export const LUNAR_FIRST_YEAR = ${years[0].year};
export const LUNAR_START = '1901-02-19';
export const LUNAR_YEARS: readonly number[] = [
${codes.map((c, i) => `${i % 10 === 0 ? '  ' : ''}0x${c.toString(16)},${i % 10 === 9 ? '\n' : ' '}`).join('').trimEnd()}
];
`;
fs.writeFileSync(path.join(__dirname, '../packages/shared/src/lunarData.ts'), out);
console.log(`農曆表：${years.length} 年`);
