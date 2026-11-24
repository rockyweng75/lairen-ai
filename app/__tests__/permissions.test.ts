/* eslint-disable @typescript-eslint/no-require-imports */
const appJson = require('../app.json');

describe('Android 權限最小化（PR #78、#79）', () => {
  it('用 blockedPermissions 移除 READ_MEDIA_IMAGES／READ_MEDIA_VIDEO', () => {
    expect(appJson.expo.android.blockedPermissions).toEqual(expect.arrayContaining([
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
    ]));
  });
  it('不擋 READ_EXTERNAL_STORAGE（Android 12 以下選照片要用）', () => {
    expect(appJson.expo.android.blockedPermissions).not.toContain('android.permission.READ_EXTERNAL_STORAGE');
    expect(appJson.expo.android.permissions ?? []).not.toContain('android.permission.READ_MEDIA_IMAGES');
  });
});
