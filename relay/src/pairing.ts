import { randomInt } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import QRCode from 'qrcode';
import { RELAY_VERSION } from './version';

/**
 * #105 配對：設定網頁（只限家裡網路）顯示 QR，內容＝中繼位址＋一次性配對碼（10 分鐘），不含家庭金鑰。
 * App 掃描後以配對碼代替管理密碼登記家庭；配對碼用一次就失效，只放記憶體（重啟就失效）。
 */
export const PAIR_PREFIX = 'LAIRENRELAY1:';
export const PAIR_TTL_MS = 10 * 60 * 1000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function encodePair(p: { lan: string; wan?: string; code: string }): string {
  return PAIR_PREFIX + Buffer.from(JSON.stringify({ v: 1, u: p.lan, ...(p.wan ? { x: p.wan } : {}), c: p.code }), 'utf8').toString('base64url');
}

export function pairCodes(now: () => number = Date.now) {
  const codes = new Map<string, number>();
  const sweep = () => { const t = now(); for (const [c, exp] of codes) if (exp <= t) codes.delete(c); };
  return {
    issue(): { code: string; exp: number } {
      sweep();
      // 同時最多 5 組（重新整理網頁會產生新的）
      while (codes.size >= 5) codes.delete(codes.keys().next().value!);
      let code = '';
      for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
      const exp = now() + PAIR_TTL_MS;
      codes.set(code, exp);
      return { code, exp };
    },
    /** 有效就用掉（一次性） */
    consume(code: unknown): boolean {
      sweep();
      if (typeof code !== 'string' || !codes.has(code)) return false;
      codes.delete(code);
      return true;
    },
  };
}

/** 私有網段（IPv4 10／172.16-31／192.168、loopback；IPv6 ::1、fc00::/7、fe80::/10；含 ::ffff: 對映） */
export function isPrivateAddr(addr: string | undefined | null): boolean {
  if (!addr) return false;
  const a = addr.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:/, '');
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(a);
  if (m) {
    const [x, y] = [Number(m[1]), Number(m[2])];
    return x === 10 || x === 127 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168);
  }
  return a === '::1' || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
}

/** 經過反向代理或通道（Cloudflare Tunnel、Tailscale serve…）的請求會帶這些標頭：設定網頁一律拒絕 */
const PROXY_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'tailscale-user-login'];
export function fromLan(remote: string | undefined, headers: Record<string, string | string[] | undefined>): boolean {
  return isPrivateAddr(remote) && !PROXY_HEADERS.some((h) => headers[h] !== undefined);
}

/** Host 標頭是不是手機連得到的家裡網路 IP（不是 127.0.0.1、不是名稱） */
export function lanHost(host: string | undefined): string | null {
  if (!host) return null;
  const h = host.trim().toLowerCase();
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(h);
  if (!m || m[1].startsWith('127.') || !isPrivateAddr(m[1])) return null;
  return h;
}

export async function diskOf(dir: string): Promise<{ free: number; total: number } | null> {
  try {
    await fs.mkdir(dir, { recursive: true });
    const s = await fs.statfs(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

export async function countHouseholds(dataDir: string): Promise<number> {
  try {
    const list = await fs.readdir(dataDir, { withFileTypes: true });
    let n = 0;
    for (const d of list) if (d.isDirectory()) { try { await fs.access(path.join(dataDir, d.name, 'meta.json')); n++; } catch { /* 不是家庭資料夾 */ } }
    return n;
  } catch {
    return 0;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const gb = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`;

/** 設定網頁（不載入任何外部資源） */
export async function setupPage(o: { relayId?: string; host: string | null; publicUrl?: string; code: string | null; exp: number | null; disk: { free: number; total: number } | null; households: number }): Promise<string> {
  const lan = o.host ? `http://${o.host}` : null;
  const qr = lan && o.code ? await QRCode.toString(encodePair({ lan, wan: o.publicUrl, code: o.code }), { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }) : null;
  const until = o.exp ? new Date(o.exp).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: process.env.TZ || 'Asia/Taipei' }) : '';
  return `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>來人 AI 同步中繼</title>
<style>
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--ink:#1d2433;--muted:#5d6778;--accent:#0b6e8a}
@media (prefers-color-scheme:dark){:root{--bg:#12161d;--card:#1c222c;--ink:#e8ecf2;--muted:#a3adbd;--accent:#5cc4e0}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,"Noto Sans TC",sans-serif}
main{max-width:440px;margin:0 auto;padding:24px 16px}
.card{background:var(--card);border-radius:16px;padding:20px;margin-bottom:16px}
h1{font-size:22px;margin:0 0 4px}.muted{color:var(--muted);font-size:14px}
.qr{background:#fff;border-radius:12px;padding:8px;max-width:280px;margin:12px auto}.qr svg{display:block;width:100%;height:auto}
.code{font:600 28px/1.2 ui-monospace,monospace;letter-spacing:4px;text-align:center}
a{color:var(--accent)}
</style></head><body><main>
<h1>來人 AI 同步中繼</h1>
<p class="muted">${o.relayId ? `中繼代號 <b data-testid="relay-id">${esc(o.relayId)}</b>・` : ''}版本 ${RELAY_VERSION}・已登記 ${o.households} 個家庭${o.disk ? `・剩餘空間 ${gb(o.disk.free)}／${gb(o.disk.total)}` : ''}</p>
<div class="card">
${qr ? `<p>在 App 打開「家庭與設定 → 同步 → 家裡的伺服器」，按「掃描中繼 QR Code」${o.relayId ? `；或在「家裡找到的伺服器」點選代號 ${esc(o.relayId)} 的這台，輸入下方配對碼` : ''}。</p>
<div class="qr" data-testid="pair-qr">${qr}</div>
<p class="muted" style="text-align:center">配對碼（${esc(until)} 前有效、只能用一次）</p>
<p class="code" data-testid="pair-code">${esc(o.code!)}</p>
<p class="muted">QR Code 只有中繼位址與配對碼，不含家庭金鑰。過期或用掉了，<a href="/setup">重新整理</a>產生新的。</p>`
    : `<p data-testid="pair-need-ip">請用 NAS 在家裡網路的 IP 開啟這個網頁（例如 http://192.168.1.10:8787/setup），手機才連得到。</p>`}
</div>
<div class="card">
<p><b>外出時也要同步？</b></p>
${o.publicUrl ? `<p class="muted">外網位址：${esc(o.publicUrl)}（已放進 QR Code，App 在家裡網路連不上時自動改用）</p>` : `<p class="muted">建議安裝 Tailscale 並用 <code>tailscale serve</code> 取得 https 網址，再設定環境變數 PUBLIC_URL，重新啟動後就會放進 QR Code。</p>`}
</div>
<p class="muted">這個網頁只能在家裡網路開啟。</p>
</main></body></html>`;
}
