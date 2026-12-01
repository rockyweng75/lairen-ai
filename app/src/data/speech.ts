import * as Speech from 'expo-speech';

/**
 * ＃113 招呼語音：用手機的文字轉語音念出招呼（台灣中文），念完再開始聆聽。
 * 念不出來（網頁、沒有語音引擎）或逾時就直接繼續，不擋流程。內容不送出、不存檔（系統 TTS 在手機上處理）。
 */
export function speakThen(text: string, then: () => void, timeoutMs = 4000): () => void {
  let done = false;
  const finish = () => { if (done) return; done = true; clearTimeout(timer); then(); };
  const timer = setTimeout(finish, timeoutMs);
  try {
    Speech.speak(text, { language: 'zh-TW', rate: 1.05, onDone: finish, onStopped: finish, onError: finish });
  } catch {
    finish();
  }
  return () => { done = true; clearTimeout(timer); try { void Speech.stop(); } catch { /* 沒有語音引擎 */ } };
}
