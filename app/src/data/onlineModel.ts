import { buildOnlineRequest, canSendKey, checkUrlPolicy, hostOf, KEY_HOSTS, ONLINE_PROVIDERS, onlineErrorMessage, readOnlineResponse, redact, validateOnlineConfig, type OnlineConfig, type OnlineImage, type OnlineProvider, type OnlineRequest } from '@home/shared';
import { readSecret, writeSecret } from './secrets';
import { emitOwnKeyChange, loadKeyShare, usableShares } from './keyShare';

/** 線上模型設定：只存在這台裝置的加密區（金鑰不寫進變更紀錄、不同步給家人；網頁版預設只存本次工作階段） */
export interface OnlineSettings extends OnlineConfig {
  enabled: boolean;
  /** #57 主機白名單：金鑰只送到這個主機（協定＋主機＋埠）；改服務網址就要重新輸入金鑰 */
  boundHost?: string | null;
}
const KEY = 'ai.online';
export const DEFAULT_ONLINE: OnlineSettings = { enabled: false, provider: 'gemini', apiKey: '', model: ONLINE_PROVIDERS.gemini.defaultModel, baseUrl: '' };

/** 這組設定的金鑰應該送去的主機：內建服務是固定主機，相容服務是使用者填的網址 */
export function keyHostFor(cfg: Pick<OnlineConfig, 'provider' | 'baseUrl'>): string | null {
  const fixed: Partial<Record<OnlineProvider, string>> = { gemini: KEY_HOSTS.gemini, claude: KEY_HOSTS.claude, openai: KEY_HOSTS.openai };
  return fixed[cfg.provider] ?? (cfg.baseUrl ? hostOf(cfg.baseUrl) : null);
}

/** 換了服務或網址：金鑰要重新輸入（不能帶著舊金鑰送到新的地方） */
export function keyStillBound(prev: Pick<OnlineSettings, 'provider' | 'baseUrl'>, next: Pick<OnlineSettings, 'provider' | 'baseUrl'>): boolean {
  return keyHostFor(prev) !== null && keyHostFor(prev) === keyHostFor(next);
}

export async function loadOnline(): Promise<OnlineSettings> {
  const s = { ...DEFAULT_ONLINE, ...((await readSecret<OnlineSettings>(KEY).catch(() => null)) ?? {}) };
  // 舊資料還沒綁定主機：以目前的設定綁定（這是使用者當初自己填的）
  if (s.boundHost === undefined) s.boundHost = s.apiKey ? keyHostFor(s) : null;
  return s;
}
export async function saveOnline(s: OnlineSettings): Promise<void> {
  await writeSecret(KEY, { ...s, boundHost: s.apiKey ? keyHostFor(s) : null });
  emitOwnKeyChange();
}
/**
 * #93 家人分享的線上模型金鑰（這台自己的沒設定才用；關閉「使用家人分享的金鑰」時為 null）。
 * 綁定主機沿用擁有者設定（收件時已檢查與服務一致），送出前照舊 canSendKey。
 */
export async function loadSharedOnline(): Promise<(OnlineSettings & { sharedBy: string }) | null> {
  const ks = await loadKeyShare().catch(() => null);
  const r = ks ? usableShares(ks, ks.householdId).find((x) => x.service === 'ai') : undefined;
  if (!r) return null;
  const v = r.secret as { provider: OnlineProvider; apiKey: string; model: string; baseUrl: string; boundHost: string };
  if (!(v.provider in ONLINE_PROVIDERS) || keyHostFor(v) !== v.boundHost) return null;
  return { enabled: true, provider: v.provider, apiKey: v.apiKey, model: v.model || ONLINE_PROVIDERS[v.provider].defaultModel, baseUrl: v.baseUrl ?? '', boundHost: v.boundHost, sharedBy: r.owner };
}

/** 可以呼叫線上模型（已開啟且設定完整） */
export const onlineReady = (s: OnlineSettings | null): s is OnlineSettings => !!s && s.enabled && !validateOnlineConfig(s);

export class OnlineError extends Error {}

/** 呼叫線上模型，回傳文字；逾時、錯誤都丟出 OnlineError（訊息可直接顯示） */
export async function callOnline(cfg: OnlineConfig & { boundHost?: string | null }, req: OnlineRequest, timeoutMs = 25000, f: typeof fetch = fetch): Promise<string> {
  const err = validateOnlineConfig(cfg);
  if (err) throw new OnlineError(err);
  const b = buildOnlineRequest(cfg, req);
  // #57：只允許 HTTPS（http 只限家裡網路）；金鑰只送到綁定的主機
  const policy = checkUrlPolicy(b.url, 'key');
  if (!policy.ok) throw new OnlineError(policy.reason);
  if (cfg.apiKey && !canSendKey(cfg.boundHost === undefined ? keyHostFor(cfg) : cfg.boundHost, b.url)) throw new OnlineError('金鑰只會送到當初設定的服務網址；改了網址請重新輸入金鑰');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await f(b.url, { method: 'POST', headers: b.headers, body: b.body, signal: ctl.signal });
  } catch (e) {
    throw new OnlineError((e as Error).name === 'AbortError' ? `${ONLINE_PROVIDERS[cfg.provider].name} 回應逾時` : redact(onlineErrorMessage(0, cfg.provider)));
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new OnlineError(redact(onlineErrorMessage(res.status, cfg.provider), { keep: ['amount'] }));
  const text = readOnlineResponse(cfg.provider, await res.json().catch(() => null));
  if (!text.trim()) throw new OnlineError(`${ONLINE_PROVIDERS[cfg.provider].name} 沒有回傳內容`);
  return text;
}

/** 照片縮到寬 768px、JPEG 0.6，轉成 base64 給模型（原圖不上傳） */
export async function photoForModel(uri: string): Promise<OnlineImage> {
  const M = await import('expo-image-manipulator');
  const r = await M.manipulateAsync(uri, [{ resize: { width: 768 } }], { compress: 0.6, format: M.SaveFormat.JPEG, base64: true });
  if (!r.base64) throw new OnlineError('照片處理失敗');
  return { mimeType: 'image/jpeg', base64: r.base64 };
}
