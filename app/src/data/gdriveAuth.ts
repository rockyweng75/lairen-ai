import { DriveError } from '@home/shared';
import * as AuthSession from 'expo-auth-session';
import * as Google from 'expo-auth-session/providers/google';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { useCallback } from 'react';
import { Platform } from 'react-native';
import { resolveGoogleResult, type GoogleAuthResult } from './googleSignInResult';
import { readSecret, writeSecret } from './secrets';

WebBrowser.maybeCompleteAuthSession();

/**
 * Google 登入（同步管道 A）。權杖只存在這台裝置的加密區（#56），不寫進變更紀錄、不放進邀請碼。
 * 使用者自行建立的 OAuth 用戶端 ID 填在 app.json → expo.extra.google。
 *
 * 範圍用 drive（完整雲端硬碟）：drive.file 只能存取「自己用這個 App 建立或開啟」的檔案，
 * 看不到其他家人裝置上傳到同一個資料夾的批次；App 只讀寫使用者選定的同步資料夾。
 */
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive', 'openid', 'email'];
const KEY = 'gdrive.auth';
const discovery = { tokenEndpoint: 'https://oauth2.googleapis.com/token' };

interface Stored { accessToken: string; expiresAt: number; refreshToken: string | null; clientId: string; email: string | null }

const fromConfig = (Constants.expoConfig?.extra?.google ?? {}) as { webClientId?: string; androidClientId?: string; iosClientId?: string };
/** 網頁版用戶端 ID 也可在建置時以 EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID 提供（e2e 與自行部署網頁版用；app.json 有填時以 app.json 為準） */
const ids = { ...fromConfig, webClientId: fromConfig.webClientId || process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '' };
const clientId = Platform.select({ android: ids.androidClientId, ios: ids.iosClientId, default: ids.webClientId }) ?? '';
/** 是否已填 Google 用戶端 ID */
export const googleConfigured = !!clientId;

export async function driveAccount(): Promise<{ email: string | null } | null> {
  const s = await readSecret<Stored>(KEY);
  return s ? { email: s.email } : null;
}
export async function signOutDrive() {
  await writeSecret(KEY, null);
}

/** 同步時取得存取權杖：有效就用；過期用更新權杖換新；網頁版沒有更新權杖，需重新登入 */
export async function getDriveToken(force = false): Promise<string> {
  const s = await readSecret<Stored>(KEY);
  if (!s) throw new DriveError('尚未登入 Google，請到「家庭」頁重新連結雲端硬碟', 401);
  if (!force && s.expiresAt - 60_000 > Date.now()) return s.accessToken;
  if (!s.refreshToken) throw new DriveError('Google 登入已過期，請重新登入', 401);
  try {
    const r = await AuthSession.refreshAsync({ clientId: s.clientId, refreshToken: s.refreshToken }, discovery);
    const next: Stored = { ...s, accessToken: r.accessToken, refreshToken: r.refreshToken ?? s.refreshToken, expiresAt: Date.now() + (r.expiresIn ?? 3600) * 1000 };
    await writeSecret(KEY, next);
    return next.accessToken;
  } catch {
    throw new DriveError('Google 登入已過期，請重新登入', 401);
  }
}

async function fetchEmail(token: string): Promise<string | null> {
  try {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    return r.ok ? ((await r.json()) as { email?: string }).email ?? null : null;
  } catch {
    return null;
  }
}

/** 登入 Google 並保存權杖；回傳帳號 email（取消則為 null） */
export function useGoogleSignIn() {
  const [request, , prompt] = Google.useAuthRequest({
    webClientId: ids.webClientId || 'not-configured',
    androidClientId: ids.androidClientId || 'not-configured',
    iosClientId: ids.iosClientId || 'not-configured',
    scopes: DRIVE_SCOPES,
    extraParams: { access_type: 'offline', prompt: 'consent' },
    // Android／iOS 拿到的是一次性 code：自己換（hook 自動交換的結果不會從 prompt 回傳，見 googleSignInResult.ts）
    shouldAutoExchangeCode: false,
  });
  const signIn = useCallback(async (): Promise<string | null> => {
    if (!googleConfigured) throw new Error('尚未設定 Google 用戶端 ID（app.json → extra.google）');
    const res = await prompt();
    const auth = await resolveGoogleResult(res as GoogleAuthResult, async (code) => {
      const t = await AuthSession.exchangeCodeAsync(
        { clientId, code, redirectUri: request?.redirectUri ?? '', extraParams: { code_verifier: request?.codeVerifier ?? '' } },
        discovery,
      );
      return { accessToken: t.accessToken, expiresIn: t.expiresIn, refreshToken: t.refreshToken ?? null };
    });
    if (!auth) return null;
    const email = await fetchEmail(auth.accessToken);
    await writeSecret(KEY, { accessToken: auth.accessToken, expiresAt: Date.now() + (auth.expiresIn ?? 3600) * 1000, refreshToken: auth.refreshToken ?? null, clientId, email } satisfies Stored);
    return email ?? '';
  }, [prompt, request]);
  return { ready: !!request && googleConfigured, configured: googleConfigured, signIn };
}
