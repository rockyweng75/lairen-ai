import { PET_FOODS } from './pet';
import type { PetCare, PetCareKind } from './petVitals';

/**
 * 照顧時間軸（issue 205）：「今天誰照顧了牠」。依台北日期分組、新到舊，最多 7 天。
 */
export const PET_CARE_LABEL: Record<PetCareKind, string> = { feed: '餵食', bath: '洗澡', sleep: '哄睡', ball: '玩球', pat: '摸頭', tickle: '搔癢', five: '擊掌' };
export const PET_TIMELINE_DAYS = 7;

export interface PetTimelineRow { at: string; time: string; by: string | null; text: string }
export interface PetTimelineDay { date: string; rows: PetTimelineRow[] }

const taipei = (iso: string) => new Date(Date.parse(iso) + 8 * 3600000).toISOString();

export function petCareText(c: Pick<PetCare, 'kind' | 'food'>): string {
  const food = c.kind === 'feed' && c.food ? PET_FOODS.find((f) => f[0] === c.food)?.[1] : undefined;
  return food ? `${PET_CARE_LABEL[c.kind]}（${food}）` : PET_CARE_LABEL[c.kind];
}

export function petTimeline(cares: ReadonlyArray<PetCare & { createdBy?: string | null }>, nowIso: string, days = PET_TIMELINE_DAYS): PetTimelineDay[] {
  const today = taipei(nowIso).slice(0, 10);
  const from = taipei(new Date(Date.parse(`${today}T00:00:00+08:00`) - (days - 1) * 86400000).toISOString()).slice(0, 10);
  const out: PetTimelineDay[] = [];
  for (const c of [...cares].filter((x) => x.at <= nowIso).sort((a, b) => (a.at < b.at ? 1 : -1))) {
    const t = taipei(c.at);
    const date = t.slice(0, 10);
    if (date < from) break;
    if (out[out.length - 1]?.date !== date) out.push({ date, rows: [] });
    out[out.length - 1].rows.push({ at: c.at, time: t.slice(11, 16), by: c.createdBy ?? null, text: petCareText(c) });
  }
  return out;
}
