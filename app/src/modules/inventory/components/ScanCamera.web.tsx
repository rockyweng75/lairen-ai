import { useState } from 'react';
import { View } from 'react-native';
import { Button, FormField } from '../../../components';
import { useTheme } from '../../../theme';

/** 網頁版：貼上掃描內容（商品條碼數字或發票 QR 文字） */
export function ScanCamera({ onScan }: { onScan: (text: string) => void; paused: boolean; height?: number }) {
  const t = useTheme();
  const [text, setText] = useState('');
  return (
    <View style={{ gap: t.space[2] }}>
      <FormField label="網頁版請貼上掃描內容" value={text} onChangeText={setText} placeholder="商品條碼數字或發票 QR Code 文字" autoCapitalize="none" multiline testID="scan-input" />
      <Button label="送出" size="md" disabled={!text.trim()} onPress={() => { onScan(text.trim()); setText(''); }} testID="scan-submit" />
    </View>
  );
}
