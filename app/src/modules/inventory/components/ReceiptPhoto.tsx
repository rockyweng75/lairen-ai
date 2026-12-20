import { View } from 'react-native';
import { Button } from '../../../components';
import { pickPhoto } from '../../../data/pickPhoto';
import { useTheme } from '../../../theme';
import { PhotoSlot } from './ItemSheet';

/**
 * 收據照片欄位（#79）：縮圖＋「拍照」「從相簿選擇」。
 * 收據多半已經拍好在相簿；Android 13 以上走系統相片挑選器，不需要任何相片權限。
 * onPicked 拿到照片 uri，由呼叫端存進照片快取（savePhoto）並把雜湊寫進表單。
 */
export function ReceiptPhotoField({ label = '收據照片', uri, onPicked, testID }: { label?: string; uri?: string; onPicked: (uri: string) => void | Promise<void>; testID?: string }) {
  const t = useTheme();
  const pick = async (source: 'camera' | 'library') => {
    const p = await pickPhoto(source);
    if (p) await onPicked(p.uri);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }} testID={testID}>
      <View style={{ width: t.size.touch * 2 }}>
        <PhotoSlot label={label} uri={uri} onPick={() => void pick('camera')} testID={testID ? `${testID}-slot` : undefined} />
      </View>
      <View style={{ flex: 1, gap: t.space[2] }}>
        <Button label="拍照" icon="camera" size="sm" variant="outline" onPress={() => void pick('camera')} testID={testID ? `${testID}-camera` : undefined} />
        <Button label="從相簿選擇" icon="photo" size="sm" variant="outline" onPress={() => void pick('library')} testID={testID ? `${testID}-library` : undefined} />
      </View>
    </View>
  );
}
