import { trimTrailing } from '../trim';
/**
 * 線上模型（使用者自帶 API 金鑰；手機直接連到服務，不經開發者伺服器）。
 * 這裡只負責組請求與讀回應，送出由 App 端的 fetch 執行；金鑰只存在裝置上。
 */
export type OnlineProvider = 'gemini' | 'claude' | 'openai' | 'compatible';

export interface ProviderInfo {
  key: OnlineProvider;
  name: string;
  /** 預設模型（可自行修改） */
  defaultModel: string;
  /** 預設網址；compatible 需自行填寫 */
  baseUrl: string;
  keyHint: string;
  keyUrl: string | null;
  sendsTo: string;
}

export const ONLINE_PROVIDERS: Record<OnlineProvider, ProviderInfo> = {
  gemini: { key: 'gemini', name: 'Google Gemini', defaultModel: 'gemini-3.8-flash', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', keyHint: '在 Google AI Studio 申請（有免費額度）', keyUrl: 'https://aistudio.google.com/apikey', sendsTo: 'Google' },
  claude: { key: 'claude', name: 'Anthropic Claude', defaultModel: 'claude-haiku-5-5', baseUrl: 'https://api.anthropic.com/v1', keyHint: '在 Claude Console 申請', keyUrl: 'https://console.anthropic.com/settings/keys', sendsTo: 'Anthropic' },
  openai: { key: 'openai', name: 'OpenAI', defaultModel: 'gpt-6-luna', baseUrl: 'https://api.openai.com/v1', keyHint: '在 OpenAI Platform 申請', keyUrl: 'https://platform.openai.com/api-keys', sendsTo: 'OpenAI' },
  compatible: { key: 'compatible', name: '相容 OpenAI 格式', defaultModel: '', baseUrl: '', keyHint: 'OpenRouter、DeepSeek、Groq，或家裡的 Ollama／LM Studio', keyUrl: null, sendsTo: '你填的服務' },
};

export interface OnlineConfig { provider: OnlineProvider; apiKey: string; model: string; baseUrl?: string }
export interface OnlineImage { mimeType: string; base64: string }
export interface OnlineRequest { system: string; text: string; image?: OnlineImage; json?: boolean; maxTokens?: number }
export interface BuiltRequest { url: string; headers: Record<string, string>; body: string }

const trimSlash = (s: string) => trimTrailing(s, '/');

export function validateOnlineConfig(c: OnlineConfig): string | null {
  if (c.provider !== 'compatible' && !c.apiKey.trim()) return '請輸入 API 金鑰';
  if (!c.model.trim()) return '請輸入模型名稱';
  if (c.provider === 'compatible') {
    if (!c.baseUrl?.trim()) return '請輸入服務網址';
    if (!/^https?:\/\/[^\s]+$/.test(c.baseUrl.trim())) return '網址需以 http:// 或 https:// 開頭';
  }
  return null;
}

export function buildOnlineRequest(c: OnlineConfig, r: OnlineRequest): BuiltRequest {
  const maxTokens = r.maxTokens ?? 512;
  const model = c.model.trim();
  if (c.provider === 'gemini') {
    const parts: unknown[] = [{ text: r.text }];
    if (r.image) parts.unshift({ inline_data: { mime_type: r.image.mimeType, data: r.image.base64 } });
    return {
      url: `${ONLINE_PROVIDERS.gemini.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.apiKey.trim() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: r.system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.1, maxOutputTokens: maxTokens, ...(r.json ? { responseMimeType: 'application/json' } : {}) },
      }),
    };
  }
  if (c.provider === 'claude') {
    const content: unknown[] = [{ type: 'text', text: r.text }];
    if (r.image) content.unshift({ type: 'image', source: { type: 'base64', media_type: r.image.mimeType, data: r.image.base64 } });
    return {
      url: `${ONLINE_PROVIDERS.claude.baseUrl}/messages`,
      headers: { 'Content-Type': 'application/json', 'x-api-key': c.apiKey.trim(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0.1, system: r.system, messages: [{ role: 'user', content }] }),
    };
  }
  // OpenAI 與相容服務：Chat Completions 格式
  const base = c.provider === 'openai' ? ONLINE_PROVIDERS.openai.baseUrl : trimSlash(c.baseUrl ?? '');
  const content: unknown = r.image ? [{ type: 'text', text: r.text }, { type: 'image_url', image_url: { url: `data:${r.image.mimeType};base64,${r.image.base64}` } }] : r.text;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (c.apiKey.trim()) headers.Authorization = `Bearer ${c.apiKey.trim()}`;
  return {
    url: `${base}/chat/completions`,
    headers,
    body: JSON.stringify({ model, temperature: 0.1, max_tokens: maxTokens, messages: [{ role: 'system', content: r.system }, { role: 'user', content }] }),
  };
}

/** 從各家回應取出文字 */
export function readOnlineResponse(provider: OnlineProvider, json: unknown): string {
  const j = json as Record<string, any>;
  if (provider === 'gemini') return (j?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
  if (provider === 'claude') return (j?.content ?? []).filter((p: { type: string }) => p.type === 'text').map((p: { text: string }) => p.text).join('');
  const msg = j?.choices?.[0]?.message?.content;
  return typeof msg === 'string' ? msg : Array.isArray(msg) ? msg.map((p: { text?: string }) => p.text ?? '').join('') : '';
}

/** 依狀態碼給使用者看得懂的錯誤 */
export function onlineErrorMessage(status: number, provider: OnlineProvider): string {
  const n = ONLINE_PROVIDERS[provider].name;
  if (status === 0) return `連不上 ${n}，請確認網路`;
  if (status === 401 || status === 403) return `${n} 拒絕了金鑰，請確認 API 金鑰是否正確或已啟用`;
  if (status === 404) return `${n} 找不到這個模型，請確認模型名稱`;
  if (status === 429) return `${n} 額度用完或請求太頻繁，稍後再試`;
  if (status >= 500) return `${n} 暫時無法使用，稍後再試`;
  return `${n} 回傳錯誤（${status}）`;
}
