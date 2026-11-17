import { scanFromURLAsync } from 'expo-camera';
import { Platform } from 'react-native';

/** 讀照片裡的 QR／條碼（電子發票左右 QR、商品條碼） */
export async function scanCodes(uri: string): Promise<Array<{ type: string; data: string }>> {
  try {
    const r = await scanFromURLAsync(uri, ['qr', 'ean13', 'ean8', 'code128']);
    return r.map((x) => ({ type: String(x.type), data: x.data }));
  } catch {
    return [];
  }
}

/** 手機上文字辨識（ML Kit 中文，免費、不連網）；只在 Android 啟用 */
export async function recognizeText(uri: string): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const { default: TextRecognition, TextRecognitionScript } = await import('@react-native-ml-kit/text-recognition');
    const r = await TextRecognition.recognize(uri, TextRecognitionScript.CHINESE);
    return r.text || null;
  } catch {
    return null;
  }
}
