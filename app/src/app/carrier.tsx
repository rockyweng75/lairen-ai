import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Barcode39, Button, Chip, EmptyState } from '../components';
import { maxBrightness, restoreBrightness } from '../data/brightness';
import { useSession } from '../data/session';
import { pickCarrier, widgetCarriers } from '../data/widgets';
import { useTheme } from '../theme';
import { colors } from '../theme/tokens';

/**
 * 全螢幕手機條碼：白底大條碼＋號碼，進入時亮度調到最高、離開時還原；可切換成員。
 * 從桌面小工具（賣場模式、載具條碼）點條碼進來，連結只帶成員 id。
 */
export default function CarrierScreen() {
  const t = useTheme();
  const router = useRouter();
  const { member } = useLocalSearchParams<{ member?: string }>();
  const { sync, me } = useSession();
  const carriers = useMemo(() => widgetCarriers(sync, me?.id ?? null), [sync, me]);
  const [selected, setSelected] = useState<string | null>(typeof member === 'string' ? member : null);
  const current = pickCarrier(carriers, selected);

  useEffect(() => {
    void maxBrightness();
    return () => { void restoreBrightness(); };
  }, []);

  // 條碼卡固定白底黑條（掃描器需要），頁面其餘部分跟著深淺色主題
  const paper = colors.light.surface;
  const ink = colors.light.ink;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <View style={{ flex: 1, padding: t.space[4], paddingTop: t.space[6], gap: t.space[4] }}>
        <BackHeader title="手機條碼" />
        {current ? (
          <>
            <View style={{ flex: 1, justifyContent: 'center', gap: t.space[3] }}>
              <View style={{ alignItems: 'center', gap: t.space[4], backgroundColor: paper, borderRadius: t.radius.lg, paddingVertical: t.space[6], paddingHorizontal: t.space[3] }} testID="carrier-full">
                <Text style={[t.type.bodyStrong, { color: ink }]}>{current.name}的手機條碼</Text>
                <Barcode39 value={current.code} height={140} unit={3} testID="carrier-full-barcode" />
                <Text style={[t.type.code, { color: ink, letterSpacing: 2 }]} testID="carrier-full-code">{current.code}</Text>
              </View>
              <Text style={[t.type.caption, { color: t.c.muted, textAlign: 'center' }]}>已把螢幕調到最亮，離開後恢復</Text>
            </View>
            {carriers.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2], justifyContent: 'center' }}>
                {carriers.map((c) => <Chip key={c.memberId} role="radio" label={c.name} selected={c.memberId === current.memberId} onPress={() => setSelected(c.memberId)} testID={`carrier-member-${c.name}`} />)}
              </View>
            ) : null}
          </>
        ) : (
          <View style={{ gap: t.space[3] }}>
            <EmptyState icon="receipt" text="還沒有設定手機條碼載具。設定後，結帳時可以在這裡或桌面小工具出示給店員掃描。" testID="carrier-empty" />
            <Button label="設定手機條碼載具" block onPress={() => router.replace('/shopping?action=carrier')} testID="carrier-setup" />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
