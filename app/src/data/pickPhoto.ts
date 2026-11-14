import { Platform } from 'react-native';

export interface PickedPhoto {
  uri: string;
  mimeType?: string | null;
}

/** 拍照（網頁版改為選檔）；壓縮品質 0.5 控制大小 */
export async function pickPhoto(source: 'camera' | 'library' = 'camera'): Promise<PickedPhoto | null> {
  const ImagePicker = await import('expo-image-picker');
  const opts = { mediaTypes: ['images'] as never, quality: 0.5 };
  const useCamera = source === 'camera' && Platform.OS !== 'web';
  if (useCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return null;
  }
  const r = useCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  return { uri: r.assets[0].uri, mimeType: r.assets[0].mimeType };
}
