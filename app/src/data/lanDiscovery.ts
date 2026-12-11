import { foundRelays, type FoundRelay } from '@home/shared';
import { lanDiscoveryNative } from '../../modules/expo-lan-discovery/src';

/** issue 105-B：這台能不能自動找家裡網路上的中繼（需要 Android 原生模組；網頁、iPhone、舊版 APK 不行） */
export const canDiscoverRelays = () => !!lanDiscoveryNative;

/** 搜尋家裡網路上的同步中繼（mDNS `_lairen._tcp`，約 4 秒）；結果只收私有網段 */
export async function discoverRelays(timeoutMs = 4000): Promise<FoundRelay[]> {
  if (!lanDiscoveryNative) return [];
  return foundRelays(await lanDiscoveryNative.discover('_lairen._tcp', timeoutMs));
}
