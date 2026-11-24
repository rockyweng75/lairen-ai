import { buildOnlineRequest, ONLINE_PROVIDERS, onlineErrorMessage, readOnlineResponse, validateOnlineConfig, type OnlineConfig, type OnlineImage, type OnlineRequest } from '@home/shared';
import { readSecret, writeSecret } from './secrets';

/** 線上模型設定：只存在這台裝置的加密區（金鑰不寫進變更紀錄、不同步給家人；網頁版預設只存本次工作階段） */
export interface OnlineSettings extends OnlineConfig { enabled: boolean }
const KEY = 'ai.online';
export const DEFAULT_ONLINE: OnlineSettings = { enabled: false, provider: 'gemini', apiKey: '', model: ONLINE_PROVIDERS.gemini.defaultModel, baseUrl: '' };

export async function loadOnline(): Promise<OnlineSettings> {
  return { ...DEFAULT_ONLINE, ...((await readSecret<OnlineSettings>(KEY).catch(() => null)) ?? {}) };
}
export async function saveOnline(s: OnlineSettings): Promise<void> {
  await writeSecret(KEY, s);
}
/** 可以呼叫線上模型（已開啟且設定完整） */
export const onlineReady = (s: OnlineSettings | null): s is OnlineSettings => !!s && s.enabled && !validateOnlineConfig(s);

export class OnlineError extends Error {}

/** 呼叫線上模型，回傳文字；逾時、錯誤都丟出 OnlineError（訊息可直接顯示） */
export async function callOnline(cfg: OnlineConfig, req: OnlineRequest, timeoutMs = 25000, f: typeof fetch = fetch): Promise<string> {
  const err = validateOnlineConfig(cfg);
  if (err) throw new OnlineError(err);
  const b = buildOnlineRequest(cfg, req);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await f(b.url, { method: 'POST', headers: b.headers, body: b.body, signal: ctl.signal });
  } catch (e) {
    throw new OnlineError((e as Error).name === 'AbortError' ? `${ONLINE_PROVIDERS[cfg.provider].name} 回應逾時` : onlineErrorMessage(0, cfg.provider));
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new OnlineError(onlineErrorMessage(res.status, cfg.provider));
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
