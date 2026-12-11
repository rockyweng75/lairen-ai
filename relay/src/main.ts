import * as path from 'path';
import { createRelay } from './server';
import { advertise, relayIdOf } from './mdns';
import { resolveSecret } from './secret';
import { RELAY_VERSION } from './version';

const port = Number(process.env.PORT ?? 8787);
const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));
/** 每個來源 IP 每分鐘的請求上限與權杖錯誤上限（0＝關閉） */
const rateLimit = { requests: num(process.env.RATE_LIMIT_PER_MIN), authFailures: num(process.env.AUTH_FAIL_LIMIT_PER_MIN) };
const trustProxy = process.env.TRUST_PROXY === '1';
const publicUrl = process.env.PUBLIC_URL?.trim().replace(/\/+$/, '') || undefined;
const setupPage = process.env.SETUP_PAGE !== '0';
const mdns = process.env.MDNS !== '0';

void (async () => {
  // #105 AUTO_SECRET=1（Docker 映像預設）：沒設 RELAY_SECRET 時自動產生並存在 DATA_DIR/relay-secret
  const s = await resolveSecret({ env: process.env.RELAY_SECRET, auto: process.env.AUTO_SECRET === '1', dataDir });
  const relayId = await relayIdOf(dataDir);
  createRelay({ dataDir, adminSecret: s.secret, rateLimit, trustProxy, publicUrl, setupPage, relayId }).listen(port, '0.0.0.0', () => {
    console.log(`來人 AI 同步中繼 ${RELAY_VERSION} http://0.0.0.0:${port}（資料：${dataDir}${s.secret ? `，管理密碼：${s.source === 'file' ? `${s.file}` : '環境變數'}` : ''}）`);
    if (setupPage) console.log(`設定網頁：在家裡網路用瀏覽器開 http://<NAS 的 IP>:${port}/setup，用 App 掃描 QR Code 配對`);
    // #105-B 區網廣播（Docker 需 host 網路）
    if (mdns) {
      try {
        const stop = advertise({ port, id: relayId, setupPage });
        console.log(`區網廣播 _lairen._tcp（中繼代號 ${relayId}）`);
        for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { stop(); setTimeout(() => process.exit(0), 300); });
      } catch (e) {
        console.log('區網廣播失敗（不影響同步）：', e instanceof Error ? e.message : e);
      }
    }
  });
})();
