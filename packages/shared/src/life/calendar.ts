import type { LifeFetcher } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { shiftDate, taipeiDate, weekdayOfDate } from './time';

/**
 * 政府行政機關辦公日曆表（人事行政總處，政府資料開放平臺 14718，免申請）。
 * 先讀資料集詮釋資料（data.gov.tw API v2）找出當年度 CSV，再下載 CSV；一年抓一次，快取到年底。
 * CSV 欄位依序：西元日期（YYYYMMDD）、星期、是否放假（0 上班、2 放假）、備註。2026-11-19 查詢；
 * 編碼未能確認，解析只依欄位位置與數字，不依標題文字。
 */
export interface CalendarDay { date: string; holiday: boolean; note: string }

function calendarLine(line: string): CalendarDay | null {
  const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  if (!/^\d{8}$/.test(cols[0] ?? '')) return null;
  const d = cols[0];
  return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, holiday: cols[2] === '2', note: cols[3] ?? '' };
}
const calendarLines = (text: string) => text.replace(/^﻿/, '').split(/\r?\n/);

export function parseCalendarCsv(text: string): CalendarDay[] {
  const out: CalendarDay[] = [];
  for (const line of calendarLines(text)) {
    const day = calendarLine(line);
    if (day) out.push(day);
  }
  if (!out.length) throw new Error('沒有日曆資料');
  return out;
}

/** 讓出主執行緒一次（下一輪事件迴圈），讓畫面先處理觸控與繪製 */
export const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * #87：分段解析（每 chunk 行讓出主執行緒一次），檔案再大也不會一次卡住畫面。
 * 實際一年約 366 行、6 KB，不到一段，不會多等；量測見 docs/progress.md。
 */
export async function parseCalendarCsvChunked(text: string, chunk = 500, yieldFn: () => Promise<void> = yieldToUi): Promise<CalendarDay[]> {
  const lines = calendarLines(text);
  const out: CalendarDay[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i > 0 && i % chunk === 0) await yieldFn();
    const day = calendarLine(lines[i]);
    if (day) out.push(day);
  }
  if (!out.length) throw new Error('沒有日曆資料');
  return out;
}

/** data.gov.tw 資料集詮釋資料：找出某年的 CSV 下載網址（排除 Google 行事曆專用版） */
export function calendarCsvUrl(metaJson: string, year: number): string | null {
  const j = JSON.parse(metaJson) as { result?: { distribution?: Array<{ resourceDescription?: string; resourceFormat?: string; resourceDownloadUrl?: string }> } };
  const roc = String(year - 1911);
  const list = (j.result?.distribution ?? []).filter((d) => (d.resourceFormat ?? '').toUpperCase().includes('CSV') && d.resourceDownloadUrl);
  const hit = list.find((d) => (d.resourceDescription ?? '').includes(roc) && !/google/i.test(d.resourceDescription ?? ''))
    ?? list.find((d) => (d.resourceDescription ?? '').includes(roc));
  return hit?.resourceDownloadUrl ?? null;
}

export interface Holiday { from: string; to: string; days: number; name: string }

/** 連假：連續 3 天以上放假（含週末） */
export function longHolidays(days: CalendarDay[], min = 3): Holiday[] {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const out: Holiday[] = [];
  let run: CalendarDay[] = [];
  const flush = () => {
    if (run.length >= min) out.push({ from: run[0].date, to: run[run.length - 1].date, days: run.length, name: run.map((d) => d.note).find((n) => n && !/^(星期|週)/.test(n)) ?? '連假' });
    run = [];
  };
  for (const d of sorted) {
    if (d.holiday && (!run.length || shiftDate(run[run.length - 1].date, 1) === d.date)) run.push(d);
    else { flush(); if (d.holiday) run.push(d); }
  }
  flush();
  return out;
}

/** 補班日：週末但要上班 */
export const makeupWorkdays = (days: CalendarDay[]) => days.filter((d) => !d.holiday && [0, 6].includes(weekdayOfDate(d.date)));

export const isHoliday = (days: CalendarDay[], date: string) => days.find((d) => d.date === date)?.holiday ?? [0, 6].includes(weekdayOfDate(date));

export interface CalendarLog { attempts: Record<string, number[]> }

/** 一年抓一次：沒有今年的資料就抓；11 月起補抓明年（每年度最多 2 次、間隔至少 7 天） */
export function calendarYearsDue(nowMs: number, have: number[], log: CalendarLog): number[] {
  const today = taipeiDate(nowMs);
  const y = Number(today.slice(0, 4));
  const want = [y, ...(Number(today.slice(5, 7)) >= 11 ? [y + 1] : [])];
  return want.filter((yr) => {
    if (have.includes(yr)) return false;
    const tries = log.attempts[yr] ?? [];
    return tries.length < 2 && (!tries.length || nowMs - tries[tries.length - 1] >= 7 * 86400_000);
  });
}

const CAL_LOG = 'calendar.log';
const calKey = (y: number) => `calendar.${y}`;

/** 同一個 fetcher 同時只跑一次（家庭計劃月曆與生活資訊可能同時觸發；否則兩邊各記一次嘗試，提早用完一年 2 次） */
const running = new WeakMap<LifeFetcher, Promise<void>>();

/**
 * 補抓辦公日曆：沒有今年的資料就抓；11 月起補抓明年；每年度最多 2 次（間隔 ≥ 7 天）。
 * #83：家庭計劃月曆不論生活資訊模組是否開啟都會呼叫（App 的 lifeFetcher 把 calendar 列在 alwaysOn）。
 */
export function refreshCalendar(f: LifeFetcher, nowMs: number): Promise<void> {
  const cur = running.get(f);
  if (cur) return cur;
  const p = doRefreshCalendar(f, nowMs).finally(() => running.delete(f));
  running.set(f, p);
  return p;
}

async function doRefreshCalendar(f: LifeFetcher, nowMs: number): Promise<void> {
  const y = Number(taipeiDate(nowMs).slice(0, 4));
  const have: number[] = [];
  for (const yr of [y, y + 1]) if (await f.cached(calKey(yr))) have.push(yr);
  const log = (await f.cached<CalendarLog>(CAL_LOG))?.data ?? { attempts: {} };
  for (const yr of calendarYearsDue(nowMs, have, log)) {
    // 詮釋資料快取 1 天：同一次更新要補兩個年度時只查一次
    const meta = await f.request({ key: 'calendar.meta', source: 'calendar', url: LIFE_SOURCES.calendar.endpoint, ttl: 86400_000, parse: (t) => t });
    if (meta.status !== 'fresh' && meta.status !== 'cached' && meta.status !== 'error') continue;
    log.attempts[yr] = [...(log.attempts[yr] ?? []), nowMs];
    await f.writeCache(CAL_LOG, log);
    const url = meta.data ? calendarCsvUrl(meta.data, yr) : null;
    if (!url) continue;
    await f.request({ key: calKey(yr), source: 'calendar', url, ttl: LIFE_TTL.calendar, force: true, parse: (t) => parseCalendarCsvChunked(t) });
  }
}

export async function cachedCalendar(f: LifeFetcher, nowMs: number): Promise<CalendarDay[]> {
  const y = Number(taipeiDate(nowMs).slice(0, 4));
  const out: CalendarDay[] = [];
  for (const yr of [y, y + 1]) out.push(...((await f.cached<CalendarDay[]>(calKey(yr)))?.data ?? []));
  return out;
}

