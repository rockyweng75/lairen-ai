import {
  checkUrlPolicy, collectNames, feedbackClient, feedbackPayloadProblem, feedbackQuota, feedbackStatusOf, renderReport, reportSections, reportTitle,
  type FeedbackPayload, type FeedbackState, type ReportSection, type SensitiveName,
} from '@home/shared';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { diagContext, diagEntries } from './diagLog';
import { entryViews } from '../modules/ledger/data';
import { persist } from './persist';
import type { SyncState } from './sync';
import type { EntryFields } from '../modules/ledger/data';

/**
 * 回報問題（#86）：組裝回報（分段、可刪段落、再模糊化一次）、送出管道、我的回報。
 * - 分享／複製：不需要任何設定
 * - Apps Script → GitHub issue：網址在建置時設定（EXPO_PUBLIC_FEEDBACK_URL 或 app.json extra.feedbackUrl），沒設定就隱藏
 * - 每台 24 小時最多 5 次；client＝SHA-256(隨機回報 id)，回報 id 只用在回報、和同步用的裝置 id 無關
 */
const extra = (Constants.expoConfig?.extra ?? {}) as { feedbackUrl?: unknown; feedbackStatusUrl?: unknown; feedbackKey?: unknown };
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const httpsOnly = (u: string | null) => (u && checkUrlPolicy(u, 'key').ok && u.startsWith('https://') ? u : null);

export const feedbackUrl = (): string | null => httpsOnly(str(process.env.EXPO_PUBLIC_FEEDBACK_URL) ?? str(extra.feedbackUrl));
export const feedbackStatusUrl = (): string | null => httpsOnly(str(process.env.EXPO_PUBLIC_FEEDBACK_STATUS_URL) ?? str(extra.feedbackStatusUrl));
const feedbackKey = (): string | null => str(process.env.EXPO_PUBLIC_FEEDBACK_KEY) ?? str(extra.feedbackKey);

export const FEEDBACK_SENT_KEY = 'feedback.sent';
export const FEEDBACK_MINE_KEY = 'feedback.mine';
export const FEEDBACK_ID_KEY = 'feedback.reportId';

// ── 名稱來源（模糊化用） ─────────────────────────────

/** 這台看得到的名稱：家庭、成員、物品、位置、帳目（含自己解得開的個人帳）、商店、車輛、計劃、生活資訊地點 */
export function namesFor(sync: SyncState, meId: string | null, openPersonal: ((sealed: string) => EntryFields | null) | null, lifePlaces: string[] = []): SensitiveName[] {
  const extraNames: SensitiveName[] = lifePlaces.map((name) => ({ name, kind: '地點' as const }));
  if (openPersonal) {
    try {
      for (const e of entryViews(sync, meId, openPersonal)) if (e.ownerUserId && e.note) extraNames.push({ name: e.note, kind: '帳目' });
    } catch { /* 個人帳解不開就略過 */ }
  }
  return collectNames(sync.entities as never, extraNames);
}

// ── 環境與組裝 ─────────────────────────────────────

export function envInfo(screen: string | null) {
  const c = (Platform as { constants?: { Model?: string; Manufacturer?: string } }).constants;
  const model = Platform.OS === 'android' && c?.Model ? `${c.Manufacturer ? `${c.Manufacturer} ` : ''}${c.Model}` : null;
  return { appVersion: Constants.expoConfig?.version ?? '0.0.0', os: Platform.OS, osVersion: Platform.OS === 'web' ? null : Platform.Version, model, screen };
}

export function buildSections(input: { description: string; steps: string; includeLogs: boolean; screen: string | null }): ReportSection[] {
  return reportSections({ description: input.description, steps: input.steps, env: envInfo(input.screen), logs: diagEntries(), includeLogs: input.includeLogs }, diagContext());
}

/** 實際要送出／分享的文字：略過刪掉的段落，再模糊化一次 */
export const finalText = (sections: ReportSection[], removed: Iterable<string>) => renderReport(sections, { ...diagContext(), removed });
export const finalTitle = (description: string) => reportTitle(description, diagContext());

// ── Apps Script 送出 ────────────────────────────────

export interface MyReport { issue: number; at: string; title: string }

async function reportId(): Promise<string> {
  const v = await persist.read<string>(FEEDBACK_ID_KEY).catch(() => null);
  if (v) return v;
  const id = Crypto.randomUUID();
  await persist.write(FEEDBACK_ID_KEY, id);
  return id;
}

export async function quota(now = Date.now()) {
  const sent = (await persist.read<number[]>(FEEDBACK_SENT_KEY).catch(() => null)) ?? [];
  return feedbackQuota(sent, now);
}

export type SubmitResult = { ok: true; issue: number } | { ok: false; error: string };

/** 送到 Apps Script（text/plain 避免瀏覽器預檢）；成功後記進「我的回報」 */
export async function submitFeedback(input: { title: string; body: string; screenshot?: FeedbackPayload['screenshot'] }, deps: { fetch?: typeof fetch; now?: number } = {}): Promise<SubmitResult> {
  const url = feedbackUrl();
  if (!url) return { ok: false, error: '回報服務尚未設定，請改用分享或複製' };
  const now = deps.now ?? Date.now();
  const q = await quota(now);
  if (!q.ok) return { ok: false, error: '這台裝置 24 小時內已送出 5 次，請稍後再試或改用分享' };
  const key = feedbackKey();
  const payload: FeedbackPayload = { v: 1, client: feedbackClient(await reportId()), title: input.title, body: input.body, appVersion: envInfo(null).appVersion, ...(key ? { key } : {}), ...(input.screenshot ? { screenshot: input.screenshot } : {}) };
  const problem = feedbackPayloadProblem(payload);
  if (problem) return { ok: false, error: problem };
  let res: { ok?: boolean; issue?: number; error?: string };
  try {
    const r = await (deps.fetch ?? fetch)(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
    res = (await r.json()) as typeof res;
  } catch {
    return { ok: false, error: '連不上回報服務，請改用分享或複製' };
  }
  if (!res?.ok || typeof res.issue !== 'number') return { ok: false, error: typeof res?.error === 'string' ? res.error.slice(0, 80) : '送出失敗，請改用分享或複製' };
  await persist.write(FEEDBACK_SENT_KEY, [...q.recent, now]);
  const mine = await loadMine();
  await persist.write(FEEDBACK_MINE_KEY, [{ issue: res.issue, at: new Date(now).toISOString(), title: input.title }, ...mine].slice(0, 50));
  return { ok: true, issue: res.issue };
}

export async function loadMine(): Promise<MyReport[]> {
  const v = await persist.read<MyReport[]>(FEEDBACK_MINE_KEY).catch(() => null);
  return Array.isArray(v) ? v.filter((x) => typeof x?.issue === 'number') : [];
}

/** 狀態由公開 JSON 取得（沒設定網址時回傳 null，畫面只顯示編號） */
export async function loadStatuses(issues: number[], deps: { fetch?: typeof fetch } = {}): Promise<Record<number, { state: FeedbackState; version?: string }> | null> {
  const url = feedbackStatusUrl();
  if (!url || !issues.length) return null;
  try {
    const json = await (await (deps.fetch ?? fetch)(url)).json();
    const out: Record<number, { state: FeedbackState; version?: string }> = {};
    for (const n of issues) {
      const s = feedbackStatusOf(json, n);
      if (s) out[n] = s;
    }
    return out;
  } catch {
    return null;
  }
}

/** 截圖：縮到寬 1080、JPEG 壓縮，超過 1 MB 再壓一次 */
export async function screenshotFrom(uri: string): Promise<{ mime: 'image/jpeg'; data: string; preview: string } | null> {
  const M = await import('expo-image-manipulator');
  for (const [width, compress] of [[1080, 0.6], [720, 0.45]] as const) {
    const r = await M.manipulateAsync(uri, [{ resize: { width } }], { compress, format: M.SaveFormat.JPEG, base64: true });
    if (r.base64 && Math.floor((r.base64.length * 3) / 4) <= 1024 * 1024) return { mime: 'image/jpeg', data: r.base64, preview: `data:image/jpeg;base64,${r.base64}` };
  }
  return null;
}
