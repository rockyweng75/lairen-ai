import { checkUrlPolicy, parseSupportPublic, shouldRefreshSupport, type SupportPublic } from '@home/shared';
import Constants from 'expo-constants';
import { persist } from './persist';

/**
 * 支持開發、未來計畫、許願板（#55）的公開 JSON：
 * - 網址在建置時設定（EXPO_PUBLIC_SUPPORT_PUBLIC_URL 或 app.json extra.supportPublicUrl），只接受 https://；沒設定就只顯示內建內容
 * - 打開相關畫面時最多一天讀一次、失敗後 6 小時內不重試；離線顯示上次結果
 * - 只下載，不送出任何資料；快取只在這台裝置（`support.public`），不寫變更紀錄、不同步
 */
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export const supportPublicUrl = (): string | null => {
  const u = str(process.env.EXPO_PUBLIC_SUPPORT_PUBLIC_URL) ?? str((Constants.expoConfig?.extra as { supportPublicUrl?: unknown } | undefined)?.supportPublicUrl);
  return u && u.startsWith('https://') && checkUrlPolicy(u, 'key').ok ? u : null;
};

export const SUPPORT_PUBLIC_KEY = 'support.public';
interface Cache { data: SupportPublic | null; fetchedAt: number | null; failedAt: number | null }

async function readCache(): Promise<Cache> {
  const v = await persist.read<Cache>(SUPPORT_PUBLIC_KEY).catch(() => null);
  return { data: v?.data ? parseSupportPublic(v.data) : null, fetchedAt: v?.fetchedAt ?? null, failedAt: v?.failedAt ?? null };
}

export interface SupportPublicResult { data: SupportPublic | null; configured: boolean; failed: boolean }

/** 讀公開 JSON：先看快取，到期才連線；`force` 只略過「一天一次」，仍遵守失敗重試間隔以外的限制 */
export async function loadSupportPublic(deps: { fetch?: typeof fetch; now?: number; force?: boolean } = {}): Promise<SupportPublicResult> {
  const url = supportPublicUrl();
  const cache = await readCache();
  if (!url) return { data: cache.data, configured: false, failed: false };
  const now = deps.now ?? Date.now();
  if (!deps.force && !shouldRefreshSupport(cache, now)) return { data: cache.data, configured: true, failed: !!cache.failedAt && !cache.fetchedAt };
  try {
    const res = await (deps.fetch ?? fetch)(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = parseSupportPublic(await res.json());
    if (!data) throw new Error('格式不正確');
    await persist.write(SUPPORT_PUBLIC_KEY, { data, fetchedAt: now, failedAt: null } satisfies Cache);
    return { data, configured: true, failed: false };
  } catch {
    await persist.write(SUPPORT_PUBLIC_KEY, { ...cache, failedAt: now } satisfies Cache).catch(() => undefined);
    return { data: cache.data, configured: true, failed: true };
  }
}
