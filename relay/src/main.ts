import * as path from 'path';
import { createRelay } from './server';

const port = Number(process.env.PORT ?? 8787);
const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const adminSecret = process.env.RELAY_SECRET || undefined;

createRelay({ dataDir, adminSecret }).listen(port, '0.0.0.0', () => {
  console.log(`居家倉管同步中繼 http://0.0.0.0:${port}（資料：${dataDir}${adminSecret ? '，已設定管理密碼' : ''}）`);
});
