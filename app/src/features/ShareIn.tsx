import { useRouter } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { setSharedIn } from '../data/handoff';
import { useSession } from '../data/session';

/** 其他 App（Gemini、Google 智慧鏡頭、相機、相簿）分享進來；網頁版不啟用 */
export function ShareInProvider({ children }: { children: ReactNode }) {
  if (Platform.OS === 'web') return <>{children}</>;
  return <ShareIntentProvider options={{ resetOnBackground: true }}>{children}</ShareIntentProvider>;
}

export function ShareInHandler() {
  if (Platform.OS === 'web') return null;
  return <Handler />;
}

function Handler() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!hasShareIntent || status !== 'ready') return;
    const file = shareIntent.files?.find((f) => (f.mimeType ?? '').startsWith('image/'));
    const text = (shareIntent.text ?? shareIntent.webUrl ?? '').trim();
    if (file || text) setSharedIn({ text: text || undefined, image: file ? { uri: file.path, mimeType: file.mimeType } : undefined });
    resetShareIntent();
    router.push('/assistant');
  }, [hasShareIntent, shareIntent, status, resetShareIntent, router]);
  return null;
}
