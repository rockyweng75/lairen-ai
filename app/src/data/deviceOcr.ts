import { scanFromURLAsync } from 'expo-camera';

/** 讀照片裡的 QR／條碼（電子發票左右 QR、商品條碼） */
export async function scanCodes(uri: string): Promise<Array<{ type: string; data: string }>> {
  try {
    const r = await scanFromURLAsync(uri, ['qr', 'ean13', 'ean8', 'code128']);
    return r.map((x) => ({ type: String(x.type), data: x.data }));
  } catch {
    return [];
  }
}

/** 網頁版不做文字辨識 */
export async function recognizeText(_uri: string): Promise<string | null> {
  return null;
}
