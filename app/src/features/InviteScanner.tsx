import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components';
import { useTheme } from '../theme';

/** 掃描邀請 QR Code（需要相機權限） */
export function InviteScanner({ onScanned, onCancel, hint = '對準家人手機上的 QR Code', fallback = '改用文字邀請碼' }: { onScanned: (value: string) => void; onCancel: () => void; hint?: string; fallback?: string }) {
  const t = useTheme();
  const [perm, request] = useCameraPermissions();
  const done = useRef(false);

  if (!perm) return <View style={{ flex: 1, backgroundColor: t.c.bg }} />;
  if (!perm.granted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4], gap: t.space[4], justifyContent: 'center' }}>
        <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>需要相機權限才能掃描 QR Code。</Text>
        <Button label="允許使用相機" block onPress={request} />
        <Button label={fallback} variant="secondary" size="md" block onPress={onCancel} />
      </SafeAreaView>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: t.c.ink }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (done.current) return;
          done.current = true;
          onScanned(data);
        }}
      />
      <SafeAreaView edges={['bottom']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: t.space[4], gap: t.space[2] }}>
        <Text style={[t.type.control, { color: t.c.onAccent, textAlign: 'center' }]}>{hint}</Text>
        <Button label="取消" variant="secondary" block onPress={onCancel} />
      </SafeAreaView>
    </View>
  );
}
