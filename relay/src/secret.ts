import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';

/**
 * #105 管理密碼來源：環境變數 RELAY_SECRET 優先；auto 時讀 DATA_DIR/relay-secret，沒有就產生一組存起來（權限 600）。
 * 配對 QR 用一次性配對碼，平常不需要知道這組密碼。
 */
export async function resolveSecret(o: { env?: string; auto: boolean; dataDir: string }): Promise<{ secret?: string; source: 'env' | 'file' | 'none'; file?: string }> {
  if (o.env) return { secret: o.env, source: 'env' };
  if (!o.auto) return { source: 'none' };
  const file = path.join(o.dataDir, 'relay-secret');
  try {
    const s = (await fs.readFile(file, 'utf8')).trim();
    if (s.length >= 16) return { secret: s, source: 'file', file };
  } catch {
    /* 第一次啟動 */
  }
  await fs.mkdir(o.dataDir, { recursive: true });
  const secret = randomBytes(24).toString('base64url');
  await fs.writeFile(file, secret + '\n', { mode: 0o600 });
  return { secret, source: 'file', file };
}
