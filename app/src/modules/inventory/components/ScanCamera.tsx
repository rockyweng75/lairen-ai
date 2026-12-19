import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../../components';
import { useTheme } from '../../../theme';

/** 連續掃描相機：同一個代碼 2 秒內不重複觸發；paused 時不處理 */
export function ScanCamera({ onScan, paused, height = 260 }: { onScan: (text: string) => void; paused: boolean; height?: number }) {
  const t = useTheme();
  const [perm, request] = useCameraPermissions();
  const last = useRef<{ text: string; at: number } | null>(null);
  if (!perm) return <View style={{ height, backgroundColor: t.c.ink, borderRadius: t.radius.xl }} />;
  if (!perm.granted) {
    return (
      <View style={{ height, borderRadius: t.radius.xl, backgroundColor: t.c.surfaceSubtle, alignItems: 'center', justifyContent: 'center', gap: t.space[3], padding: t.space[4] }}>
        <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>需要相機權限才能掃描商品條碼與發票。</Text>
        <Button label="允許使用相機" onPress={request} />
      </View>
    );
  }
  return (
    <View style={{ height, borderRadius: t.radius.xl, overflow: 'hidden', backgroundColor: t.c.ink }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'] }}
        onBarcodeScanned={paused ? undefined : ({ data }) => {
          const now = Date.now();
          if (last.current && last.current.text === data && now - last.current.at < 2000) return;
          last.current = { text: data, at: now };
          onScan(data);
        }}
      />
    </View>
  );
}
