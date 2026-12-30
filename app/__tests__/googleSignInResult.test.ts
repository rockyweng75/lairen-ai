import { resolveGoogleResult } from '../src/data/googleSignInResult';

const never = async () => { throw new Error('不該換權杖'); };

describe('Google 登入結果（Android 授權碼要自己換權杖）', () => {
  it('Android：只有 code 時用 code 換權杖', async () => {
    const seen: string[] = [];
    const t = await resolveGoogleResult({ type: 'success', params: { code: 'c1' }, authentication: null }, async (code) => {
      seen.push(code);
      return { accessToken: 'at', expiresIn: 3599, refreshToken: 'rt' };
    });
    expect(seen).toEqual(['c1']);
    expect(t).toEqual({ accessToken: 'at', expiresIn: 3599, refreshToken: 'rt' });
  });

  it('網頁：結果已帶權杖就不換', async () => {
    expect(await resolveGoogleResult({ type: 'success', params: {}, authentication: { accessToken: 'w', expiresIn: 100 } }, never))
      .toEqual({ accessToken: 'w', expiresIn: 100, refreshToken: null });
    expect(await resolveGoogleResult({ type: 'success', params: { access_token: 'q', expires_in: '200' } }, never))
      .toEqual({ accessToken: 'q', expiresIn: 200, refreshToken: null });
  });

  it('使用者取消或關掉視窗回 null', async () => {
    expect(await resolveGoogleResult({ type: 'cancel' }, never)).toBeNull();
    expect(await resolveGoogleResult({ type: 'dismiss' }, never)).toBeNull();
  });

  it('Google 回錯誤時顯示原因，不再當成取消', async () => {
    await expect(resolveGoogleResult({ type: 'error', params: { error: 'access_denied' } }, never)).rejects.toThrow('Google 登入失敗：access_denied');
    await expect(resolveGoogleResult({ type: 'error', params: { error: 'invalid_request', error_description: 'Custom URI scheme is not enabled' } }, never))
      .rejects.toThrow('Google 登入失敗：Custom URI scheme is not enabled（invalid_request）');
  });

  it('換權杖失敗帶出原因', async () => {
    await expect(resolveGoogleResult({ type: 'success', params: { code: 'c' } }, async () => { throw new Error('invalid_grant'); }))
      .rejects.toThrow('Google 換取權杖失敗：invalid_grant');
    await expect(resolveGoogleResult({ type: 'success', params: {} }, never)).rejects.toThrow('Google 沒有回傳存取權杖');
  });
});
