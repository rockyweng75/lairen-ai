import type { DocumentDto } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { API_URL, ApiError, tokens } from './api';

export interface PickedPhoto {
  uri: string;
  mimeType?: string | null;
  fileName?: string | null;
}

/** 上傳保固憑證（需連線；照片存在私有儲存，只能用簽章 URL 讀取） */
export async function uploadDocument(assetId: string, type: string, photo: PickedPhoto): Promise<DocumentDto> {
  const form = new FormData();
  form.append('id', Crypto.randomUUID());
  form.append('type', type);
  const mime = photo.mimeType ?? 'image/jpeg';
  const name = photo.fileName ?? `${type}.${mime.split('/')[1] ?? 'jpg'}`;
  if (Platform.OS === 'web') {
    const blob = await (await fetch(photo.uri)).blob();
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: photo.uri, name, type: mime } as unknown as Blob);
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}/assets/${assetId}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.access}` }, body: form });
  } catch {
    throw new ApiError({ type: 'network', title: '目前離線，照片需連線後才能上傳', status: 0 });
  }
  if (!res.ok) throw new ApiError((await res.json().catch(() => null)) ?? { type: 'about:blank', title: '上傳失敗', status: res.status });
  return res.json();
}

export async function pickPhoto(source: 'camera' | 'library'): Promise<PickedPhoto | null> {
  const ImagePicker = await import('expo-image-picker');
  const opts = { mediaTypes: ['images'] as never, quality: 0.7 };
  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return null;
  }
  const r = source === 'camera' && Platform.OS !== 'web' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, mimeType: a.mimeType, fileName: a.fileName };
}
