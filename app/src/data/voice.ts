import { matchWakeWord, WAKE_FOLLOW_UP_MS } from '@home/shared';
import type { StartOptions, VoiceEvent } from '../../modules/expo-voice/src';

/**
 * 語音控制：同一時間只有一個辨識器，兩種用法。
 * - 喚醒聆聽（wake）：App 開著時一句一句聽，句首是「來人啊」才觸發；聽完一句（或安靜逾時）就重新聆聽。
 * - 語音輸入（dictate）：助手的麥克風鍵或喚醒後的接續指令，只聽一句；結束後回到喚醒聆聽。
 * App 進背景時暫停（Android 不允許背景錄音，也省電），回前景再繼續。
 */
export interface VoiceNative {
  present: boolean;
  isAvailable(): boolean;
  /** #57：手機上的離線辨識（喚醒聆聽只用這個） */
  isOnDeviceAvailable(): boolean;
  start(opts: StartOptions): void;
  stop(): void;
  cancel(): void;
  addListener(cb: (e: VoiceEvent) => void): { remove(): void };
}

export type VoiceStatus =
  | { kind: 'off' }
  | { kind: 'wake' }
  | { kind: 'dictate'; partial: string }
  | { kind: 'paused' }
  | { kind: 'error'; message: string };

export interface DictateHandlers {
  onFinal(text: string): void;
  onPartial?(text: string): void;
  /** 沒聽到任何話（安靜逾時、沒辨識出來） */
  onNothing?(): void;
}

interface Timers { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** 重新聆聽的間隔：正常 250ms；辨識器忙或出錯時逐次加倍，最多 10 秒 */
export const RESTART_MS = 250;
export const MAX_BACKOFF_MS = 10_000;
/** 這些錯誤重試也沒用：關掉喚醒聆聽並告訴使用者 */
const FATAL: Record<string, string> = {
  permission: '沒有麥克風權限，請到系統設定允許',
  language: '這支手機的語音辨識不支援中文（台灣），請在系統設定下載離線語音',
  unavailable: '這支手機沒有可用的語音辨識服務',
  offline: '這支手機沒有離線語音辨識，不能開喚醒聆聽（聲音不能離開手機）',
};
const QUIET_ERRORS = new Set(['no-match', 'silence']);

export function createVoiceController(native: VoiceNative, timers: Timers = realTimers) {
  let wakeOn = false;
  let paused = false;
  let onWake: ((command: string) => void) | null = null;
  let dictation: DictateHandlers | null = null;
  let heard = false;
  let running = false;
  let backoff = RESTART_MS;
  let restartTimer: unknown = null;
  let followTimer: unknown = null;
  let status: VoiceStatus = { kind: 'off' };
  const listeners = new Set<(s: VoiceStatus) => void>();
  const setStatus = (s: VoiceStatus) => { status = s; listeners.forEach((l) => l(s)); };
  const idleStatus = (): VoiceStatus => (paused && wakeOn ? { kind: 'paused' } : wakeOn ? { kind: 'wake' } : { kind: 'off' });

  const clearTimers = () => {
    if (restartTimer) timers.clear(restartTimer);
    if (followTimer) timers.clear(followTimer);
    restartTimer = followTimer = null;
  };

  const listenWake = () => {
    restartTimer = null;
    if (!wakeOn || paused || dictation || running) return;
    running = true;
    // #57：喚醒聆聽只用手機上的離線辨識，聲音不離開手機
    native.start({ locale: 'zh-TW', partial: false, preferOffline: true, requireOffline: true, quiet: true });
    setStatus({ kind: 'wake' });
  };
  const scheduleWake = (ms: number) => {
    if (restartTimer) timers.clear(restartTimer);
    restartTimer = timers.set(listenWake, ms);
  };

  const finishDictation = (text: string | null) => {
    const d = dictation;
    dictation = null;
    if (followTimer) { timers.clear(followTimer); followTimer = null; }
    setStatus(idleStatus());
    if (d) { if (text && text.trim()) d.onFinal(text.trim()); else d.onNothing?.(); }
  };

  const sub = native.addListener((e) => {
    if (e.type === 'start') { backoff = RESTART_MS; return; }
    if (e.type === 'partial') {
      if (dictation) {
        heard = true;
        if (followTimer) { timers.clear(followTimer); followTimer = null; }
        dictation.onPartial?.(e.text);
        setStatus({ kind: 'dictate', partial: e.text });
      }
      return;
    }
    if (e.type === 'final') {
      if (dictation) { finishDictation(e.text); return; }
      const m = matchWakeWord(e.text);
      if (m && onWake) onWake(m.command);
      return;
    }
    if (e.type === 'error') {
      const fatal = FATAL[e.code];
      if (fatal) {
        wakeOn = false;
        running = false;
        if (dictation) finishDictation(null);
        setStatus({ kind: 'error', message: fatal });
        return;
      }
      if (dictation) { finishDictation(null); return; }
      if (!QUIET_ERRORS.has(e.code)) backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      return;
    }
    // end：喚醒聆聽就排下一輪
    running = false;
    if (dictation) { finishDictation(null); return; }
    if (wakeOn && !paused) scheduleWake(backoff);
  });

  return {
    get present() { return native.present; },
    available: () => native.present && native.isAvailable(),
    /** 喚醒聆聽可用：有手機上的離線辨識 */
    wakeAvailable: () => native.present && native.isOnDeviceAvailable(),
    status: () => status,
    subscribe(l: (s: VoiceStatus) => void) { listeners.add(l); return () => { listeners.delete(l); }; },

    /** 打開喚醒聆聽；onWake 收到「來人啊」後面的指令（可能是空字串） */
    enableWake(cb: (command: string) => void) {
      // #57：沒有手機上的離線辨識就不開放喚醒聆聽（不退回會把聲音送到語音服務的一般辨識）
      if (!native.isOnDeviceAvailable()) {
        setStatus({ kind: 'error', message: FATAL.offline });
        return;
      }
      onWake = cb;
      if (wakeOn) return;
      wakeOn = true;
      backoff = RESTART_MS;
      if (!paused) listenWake();
      else setStatus(idleStatus());
    },
    disableWake() {
      wakeOn = false;
      onWake = null;
      clearTimers();
      if (!dictation) { native.cancel(); running = false; }
      setStatus(idleStatus());
    },

    /**
     * 聽一句話（麥克風鍵、喚醒後的接續指令）。followUp：WAKE_FOLLOW_UP_MS 內沒開口就結束。
     * 會先停掉喚醒聆聽，結束後自動回去。
     */
    dictate(h: DictateHandlers, opts: { followUp?: boolean } = {}) {
      if (dictation) finishDictation(null);
      clearTimers();
      native.cancel();
      dictation = h;
      heard = false;
      running = true;
      native.start({ locale: 'zh-TW', partial: true, preferOffline: true, quiet: false });
      setStatus({ kind: 'dictate', partial: '' });
      if (opts.followUp) followTimer = timers.set(() => { followTimer = null; if (!heard) { native.cancel(); running = false; finishDictation(null); if (wakeOn && !paused) scheduleWake(RESTART_MS); } }, WAKE_FOLLOW_UP_MS);
    },
    /** 說完了：停止收音，已說的話會送出 */
    stopDictation() { if (dictation) native.stop(); },
    cancelDictation() {
      if (!dictation) return;
      dictation = null;
      clearTimers();
      native.cancel();
      running = false;
      setStatus(idleStatus());
      if (wakeOn && !paused) scheduleWake(RESTART_MS);
    },

    /** App 進背景／回前景 */
    setForeground(fg: boolean) {
      if (paused === !fg) return;
      paused = !fg;
      if (paused) {
        clearTimers();
        if (dictation) { native.cancel(); running = false; finishDictation(null); }
        native.cancel();
        running = false;
        setStatus(idleStatus());
      } else if (wakeOn) { backoff = RESTART_MS; listenWake(); }
    },
    destroy() { clearTimers(); native.cancel(); sub.remove(); listeners.clear(); },
  };
}

export type VoiceController = ReturnType<typeof createVoiceController>;
