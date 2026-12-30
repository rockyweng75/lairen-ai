/**
 * Google 登入結果整理（純函式，方便測試）。
 *
 * Android／iOS 用授權碼流程（PKCE）：Google 只回一次性 code，要再換存取權杖。
 * expo-auth-session 的 Google hook 會在 effect 裡自己換，但 promptAsync 回傳的是換之前的結果（沒有 authentication），
 * 所以關掉自動交換（shouldAutoExchangeCode: false），由這裡用 code 換；網頁版是隱含流程，結果直接帶權杖。
 */
export interface GoogleTokens { accessToken: string; expiresIn?: number; refreshToken?: string | null }

/** promptAsync 回傳值中用得到的部分（AuthSessionResult 的子集） */
export type GoogleAuthResult =
  | { type: 'success'; params: Record<string, string | undefined>; authentication?: { accessToken?: string; expiresIn?: number; refreshToken?: string | null } | null }
  | { type: 'error'; params?: Record<string, string | undefined>; error?: { message?: string; code?: string } | null }
  | { type: 'cancel' | 'dismiss' | 'opened' | 'locked' };

const reason = (params?: Record<string, string | undefined>, error?: { message?: string; code?: string } | null) =>
  params?.error_description || error?.message || params?.error || error?.code || '未知錯誤';

/** 回傳權杖；使用者取消回 null；Google 回錯誤或換權杖失敗時丟出含原因的錯誤（顯示在畫面上方便除錯） */
export async function resolveGoogleResult(res: GoogleAuthResult, exchange: (code: string) => Promise<GoogleTokens>): Promise<GoogleTokens | null> {
  if (res.type === 'error') {
    const code = res.params?.error ?? res.error?.code;
    const why = reason(res.params, res.error);
    throw new Error(`Google 登入失敗：${why}${code && code !== why ? `（${code}）` : ''}`);
  }
  if (res.type !== 'success') return null;
  const a = res.authentication;
  if (a?.accessToken) return { accessToken: a.accessToken, expiresIn: a.expiresIn, refreshToken: a.refreshToken ?? null };
  if (res.params.access_token) return { accessToken: res.params.access_token, expiresIn: Number(res.params.expires_in) || undefined, refreshToken: null };
  const code = res.params.code;
  if (!code) throw new Error('Google 沒有回傳存取權杖');
  try {
    const t = await exchange(code);
    if (!t?.accessToken) throw new Error('沒有存取權杖');
    return t;
  } catch (err) {
    throw new Error(`Google 換取權杖失敗：${err instanceof Error ? err.message : String(err)}`);
  }
}
