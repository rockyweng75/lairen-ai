import * as path from 'path';
import { createRelay } from './server';

const port = Number(process.env.PORT ?? 8787);
const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const adminSecret = process.env.RELAY_SECRET || undefined;
const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));
/** 每個來源 IP 每分鐘的請求上限與權杖錯誤上限（0＝關閉） */
const rateLimit = { requests: num(process.env.RATE_LIMIT_PER_MIN), authFailures: num(process.env.AUTH_FAIL_LIMIT_PER_MIN) };
const trustProxy = process.env.TRUST_PROXY === '1';

createRelay({ dataDir, adminSecret, rateLimit, trustProxy }).listen(port, '0.0.0.0', () => {
  console.log(`居家倉管同步中繼 http://0.0.0.0:${port}（資料：${dataDir}${adminSecret ? '，已設定管理密碼' : ''}）`);
});
