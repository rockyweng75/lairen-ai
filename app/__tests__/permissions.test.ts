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

  it('#92 位置：只要概略定位，擋掉精確、背景定位與定位前景服務', () => {
    expect(appJson.expo.android.blockedPermissions).toEqual(expect.arrayContaining([
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.FOREGROUND_SERVICE_LOCATION',
    ]));
    expect(appJson.expo.android.blockedPermissions).not.toContain('android.permission.ACCESS_COARSE_LOCATION');
    const plugin = appJson.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-location');
    expect(plugin?.[1]).toMatchObject({ isAndroidBackgroundLocationEnabled: false, isAndroidForegroundServiceEnabled: false, isIosBackgroundLocationEnabled: false, locationFullAccuracyPermission: false });
  });
});
