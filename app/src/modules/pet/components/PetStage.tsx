import { createElement, forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { parseStageEvent, petArtSender, stageHtml, type PetStageHandle, type PetStageProps } from './stage';

/** 寵物舞台（網頁）：sandbox iframe（只允許腳本，不同源），用 postMessage 溝通 */
export const PetStage = forwardRef<PetStageHandle, PetStageProps>(function PetStage({ init, onEvent, testID, accessibilityLabel }, ref) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const html = useMemo(() => stageHtml(init), [init.petId]); // eslint-disable-line react-hooks/exhaustive-deps
  const withArt = useMemo(() => petArtSender(init.parts.habit), [html]); // eslint-disable-line react-hooks/exhaustive-deps
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useImperativeHandle(ref, () => ({ send: (cmd) => frame.current?.contentWindow?.postMessage({ petCmd: withArt(cmd) }, '*') }), [withArt]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data || typeof e.data.petStage !== 'string') return;
      const ev = parseStageEvent(e.data.petStage);
      if (ev) cb.current?.(ev);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  return (
    <View style={{ flex: 1 }} testID={testID} accessible={!!accessibilityLabel} accessibilityRole={accessibilityLabel ? 'image' : undefined} accessibilityLabel={accessibilityLabel}>
      {createElement('iframe', { ref: frame, srcDoc: html, sandbox: 'allow-scripts', title: '寵物的小窩', style: { border: 0, width: '100%', height: '100%', display: 'block' } })}
    </View>
  );
});
