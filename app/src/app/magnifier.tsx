import { magnifierZoom, MAGNIFIER_RATIOS } from '@home/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Image, PanResponder, Platform, Pressable, ScrollView, Text, View, type GestureResponderEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet } from '../components';
import { Icon, type IconName } from '../components/Icon';
import { deleteTemp, readAloudSupported, readPhoto, type ReadResult } from '../data/readAloud';
import { BigButton } from '../features/BigButton';
import { READ_UNCLEAR, ReadAloudResult } from '../features/ReadAloud';
import { useTheme } from '../theme';

/**
 * ＃291 放大鏡：相機放大 2／4／8 倍、開燈、停住畫面（可以雙指再放大）、把停住的畫面念給我聽。
 * 不存到相簿；停住的畫面只在這個畫面上，繼續看或離開時刪除。辨識在手機上，不送出。
 */
export default function Magnifier() {
  const t = useTheme();
  const [perm, request] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [ratio, setRatio] = useState<number>(MAGNIFIER_RATIOS[0]);
  const [torch, setTorch] = useState(false);
  const [frozen, setFrozen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState<ReadResult | null>(null);
  const frozenRef = useRef<string | null>(null);
  frozenRef.current = frozen;
  useEffect(() => () => { void deleteTemp(frozenRef.current); }, []);

  const freeze = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const pic = await cam.current?.takePictureAsync({ quality: 0.8, shutterSound: false });
      if (pic?.uri) setFrozen(pic.uri);
    } catch { /* 拍不到就維持預覽 */ }
    setBusy(false);
  };
  const unfreeze = () => {
    void deleteTemp(frozen);
    setFrozen(null);
    setRead(null);
  };
  const readFrozen = async () => {
    if (!frozen) return;
    setBusy(true);
    setRead(await readPhoto(frozen, { keep: true }));
    setBusy(false);
  };

  const body = () => {
    if (Platform.OS === 'web') {
      return (
        <View style={{ padding: t.space[4] }} testID="magnifier-unsupported">
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>這台裝置不支援放大鏡</Text>
          <Text style={[t.type.body, { color: t.c.muted }]}>請在手機版 App 使用。</Text>
        </View>
      );
    }
    if (!perm) return <View style={{ flex: 1, backgroundColor: t.c.ink }} />;
    if (!perm.granted) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.space[3], padding: t.space[4] }}>
          <Text style={[t.type.title, { color: t.c.ink, textAlign: 'center' }]}>需要相機才能當放大鏡</Text>
          <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>畫面只在手機上顯示，不會存到相簿。</Text>
          <View style={{ alignSelf: 'stretch' }}><BigButton label="允許使用相機" onPress={() => void request()} testID="magnifier-allow" /></View>
        </View>
      );
    }
    return (
      <>
        <View style={{ flex: 1, backgroundColor: t.c.ink, overflow: 'hidden' }} testID="magnifier">
          {frozen ? <PinchImage uri={frozen} /> : <CameraView ref={cam} style={{ flex: 1 }} facing="back" zoom={magnifierZoom(ratio)} enableTorch={torch} />}
        </View>
        <View style={{ padding: t.space[3], gap: t.space[2], backgroundColor: t.c.bg }}>
          {frozen ? (
            <>
              <Text style={[t.type.body, { color: t.c.ink2, textAlign: 'center' }]}>用兩根手指可以再放大</Text>
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                <View style={{ flex: 1 }}><BigButton label="念給我聽" disabled={busy || !readAloudSupported()} onPress={() => void readFrozen()} testID="magnifier-read" /></View>
                <View style={{ flex: 1 }}><BigButton label="繼續看" tone="secondary" onPress={unfreeze} testID="magnifier-resume" /></View>
              </View>
            </>
          ) : (
            <>
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                {MAGNIFIER_RATIOS.map((r) => (
                  <Toggle key={r} label={`${r} 倍`} on={ratio === r} onPress={() => setRatio(r)} testID={`magnifier-${r}x`} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                <Toggle icon="torch" label={torch ? '關燈' : '開燈'} on={torch} onPress={() => setTorch((v) => !v)} testID="magnifier-torch" />
                <Toggle icon="freeze" label="停住畫面" on={false} onPress={() => void freeze()} testID="magnifier-freeze" />
              </View>
            </>
          )}
        </View>
      </>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[4] }}><BackHeader title="放大鏡" /></View>
      {body()}
      <BottomSheet visible={!!read || (busy && !!frozen)} onClose={() => setRead(null)} title="念給你聽" testID="magnifier-read-sheet">
        <ScrollView style={{ maxHeight: 520 }}>
          {!read ? <Text style={[t.type.title, { color: t.c.ink }]}>正在看上面寫什麼…</Text> : null}
          {read?.ok ? <ReadAloudResult paras={read.paras} /> : null}
          {read && !read.ok ? <Text style={[t.type.title, { color: t.c.ink }]}>{read.reason === 'unsupported' ? '這台裝置不支援念給我聽。' : READ_UNCLEAR}</Text> : null}
        </ScrollView>
      </BottomSheet>
    </SafeAreaView>
  );
}

function Toggle({ label, on, onPress, icon, testID }: { label: string; on: boolean; onPress: () => void; icon?: IconName; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({ flex: 1, minHeight: t.size.fab, borderRadius: t.radius.lg, borderWidth: 1, borderColor: on ? t.c.inventory : t.c.border, backgroundColor: on ? t.c.inventory : pressed ? t.c.border : t.c.surface, flexDirection: 'row', gap: t.space[2], alignItems: 'center', justifyContent: 'center' })}
    >
      {icon ? <Icon name={icon} size={24} color={on ? t.c.onAccent : t.c.ink} /> : null}
      <Text style={[t.type.title, { color: on ? t.c.onAccent : t.c.ink }]}>{label}</Text>
    </Pressable>
  );
}

/** 停住的畫面：雙指放大（1～6 倍）、單指拖曳 */
function PinchImage({ uri }: { uri: string }) {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const start = useRef({ scale: 1, x: 0, y: 0, dist: 0 });
  const dist = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => { start.current = { ...viewRef.current, dist: dist(e) }; },
    onPanResponderMove: (e, g) => {
      const d = dist(e);
      if (d > 0) {
        if (!start.current.dist) start.current = { ...viewRef.current, dist: d };
        setView((v) => ({ ...v, scale: Math.min(6, Math.max(1, start.current.scale * (d / start.current.dist))) }));
      } else {
        setView((v) => ({ ...v, x: start.current.x + g.dx, y: start.current.y + g.dy }));
      }
    },
    onPanResponderRelease: () => { if (viewRef.current.scale <= 1.01) setView({ scale: 1, x: 0, y: 0 }); },
  })).current;
  return (
    <View style={{ flex: 1 }} {...pan.panHandlers} testID="magnifier-frozen">
      <Image source={{ uri }} resizeMode="contain" style={{ flex: 1, transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.scale }] }} accessibilityLabel="停住的畫面" />
    </View>
  );
}
