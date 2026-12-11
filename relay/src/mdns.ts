import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Bonjour } from 'bonjour-service';
import { RELAY_VERSION } from './version';

/**
 * #105-B 區網自動找到中繼：以 mDNS／DNS-SD 廣播 `_lairen._tcp`。
 * TXT 只有版本、中繼代號與設定網頁路徑（不含任何密碼、配對碼或家庭資料）。
 * Docker 要用 host 網路（network_mode: host）才廣播得到家裡網路；MDNS=0 關閉。
 */
export const MDNS_TYPE = 'lairen';

/** 中繼代號：第一次啟動產生 8 碼存在 DATA_DIR/relay-id；設定網頁與 App 找到的列表都顯示，方便核對是同一台 */
export async function relayIdOf(dataDir: string): Promise<string> {
  const file = path.join(dataDir, 'relay-id');
  try {
    const s = (await fs.readFile(file, 'utf8')).trim();
    if (/^[a-f0-9]{8}$/.test(s)) return s;
  } catch {
    /* 第一次啟動 */
  }
  await fs.mkdir(dataDir, { recursive: true });
  const id = randomBytes(4).toString('hex');
  await fs.writeFile(file, id + '\n');
  return id;
}

export const mdnsName = (id: string) => `lairen-relay-${id}`;
export const mdnsTxt = (id: string, setupPage: boolean) => ({ v: RELAY_VERSION, id, ...(setupPage ? { setup: '/setup' } : {}) });

/** 開始廣播；回傳停止函式 */
export function advertise(o: { port: number; id: string; setupPage: boolean; onError?: (e: Error) => void }): () => void {
  // 廣播失敗（例如 5353 埠被占用、沒有權限）只記錄，不能讓中繼本身掛掉
  const onError = o.onError ?? ((e: Error) => console.log('區網廣播錯誤（不影響同步）：', e.message));
  const b = new Bonjour({}, onError);
  (b as unknown as { server?: { mdns?: { on(ev: string, f: (e: Error) => void): void } } }).server?.mdns?.on('error', onError);
  b.publish({ name: mdnsName(o.id), type: MDNS_TYPE, protocol: 'tcp', port: o.port, txt: mdnsTxt(o.id, o.setupPage) });
  return () => b.unpublishAll(() => b.destroy());
}
