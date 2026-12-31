import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { parseStageEvent, petArtSender, PET_STAGE_ORIGIN, stageHtml, type PetStageHandle, type PetStageProps } from './stage';

/** 寵物舞台（手機）：WebView 跑 SVG 動畫與 WebAudio 合成音效；只載入內嵌 HTML，不連網 */
export const PetStage = forwardRef<PetStageHandle, PetStageProps>(function PetStage({ init, onEvent, testID, accessibilityLabel }, ref) {
  const web = useRef<{ injectJavaScript(js: string): void } | null>(null);
  // 只在換寵物時重新載入；外型與狀態變更用 update 指令
  const html = useMemo(() => stageHtml(init), [init.petId]); // eslint-disable-line react-hooks/exhaustive-deps
  const withArt = useMemo(() => petArtSender(init.parts.habit), [html]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => ({ send: (cmd) => web.current?.injectJavaScript(`window.petCmd&&window.petCmd(${JSON.stringify(withArt(cmd))});true;`) }), [withArt]);
  return (
    <View style={{ flex: 1 }} testID={testID} accessible={!!accessibilityLabel} accessibilityRole={accessibilityLabel ? 'image' : undefined} accessibilityLabel={accessibilityLabel}>
      <WebView
        ref={web as never}
        source={{ html, baseUrl: PET_STAGE_ORIGIN }}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(r: { url: string }) => r.url === 'about:blank' || r.url === PET_STAGE_ORIGIN || r.url.startsWith('data:')}
        onMessage={(e: { nativeEvent: { data: string } }) => { const ev = parseStageEvent(e.nativeEvent.data); if (ev) onEvent?.(ev); }}
        mediaPlaybackRequiresUserAction={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        allowFileAccess={false}
        javaScriptEnabled
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
    </View>
  );
});
