import type { VoiceEvent } from '../modules/expo-voice/src';
import { createVoiceController, MAX_BACKOFF_MS, RESTART_MS, type VoiceNative } from '../src/data/voice';

function fakeNative() {
  let cb: ((e: VoiceEvent) => void) | null = null;
  const calls: string[] = [];
  const n: VoiceNative = {
    present: true,
    isAvailable: () => true,
    start: (o) => { calls.push(o.partial ? 'start:dictate' : 'start:wake'); },
    stop: () => { calls.push('stop'); },
    cancel: () => { calls.push('cancel'); },
    addListener: (f) => { cb = f; return { remove: () => { cb = null; } }; },
  };
  const emit = (...es: VoiceEvent[]) => es.forEach((e) => cb?.(e));
  return { n, calls, emit };
}

function fakeTimers() {
  let now = 0;
  let q: Array<{ at: number; fn: () => void; id: number }> = [];
  let id = 0;
  return {
    set: (fn: () => void, ms: number) => { q.push({ at: now + ms, fn, id: ++id }); return id; },
    clear: (h: unknown) => { q = q.filter((t) => t.id !== h); },
    advance(ms: number) {
      now += ms;
      for (;;) {
        const due = q.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        q = q.filter((t) => t !== due);
        due.fn();
      }
    },
    pending: () => q.map((t) => t.at - now),
  };
}

describe('喚醒聆聽', () => {
  it('句首是「來人啊」才觸發，聽完一句自動重新聆聽', () => {
    const { n, calls, emit } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    const woke: string[] = [];
    v.enableWake((c) => woke.push(c));
    expect(calls).toEqual(['start:wake']);
    expect(v.status()).toEqual({ kind: 'wake' });

    emit({ type: 'start' }, { type: 'final', text: '今天沒有來人' }, { type: 'end' });
    expect(woke).toEqual([]);
    tm.advance(RESTART_MS);
    expect(calls).toEqual(['start:wake', 'start:wake']);

    emit({ type: 'final', text: '來人啊，衛生紙剩兩包' }, { type: 'end' });
    expect(woke).toEqual(['衛生紙剩兩包']);
  });

  it('安靜逾時不加長間隔；辨識器忙就逐次加倍，最多 10 秒', () => {
    const { n, emit } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    v.enableWake(() => {});
    emit({ type: 'error', code: 'silence', message: '' }, { type: 'end' });
    expect(tm.pending()).toEqual([RESTART_MS]);
    tm.advance(RESTART_MS);
    for (let i = 0; i < 10; i++) { emit({ type: 'error', code: 'busy', message: '' }, { type: 'end' }); tm.advance(MAX_BACKOFF_MS); }
    emit({ type: 'error', code: 'busy', message: '' }, { type: 'end' });
    expect(tm.pending()).toEqual([MAX_BACKOFF_MS]);
  });

  it('沒有麥克風權限：關掉喚醒並顯示原因，不再重試', () => {
    const { n, calls, emit } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    v.enableWake(() => {});
    emit({ type: 'error', code: 'permission', message: '' }, { type: 'end' });
    tm.advance(60_000);
    expect(calls).toEqual(['start:wake']);
    expect(v.status()).toEqual({ kind: 'error', message: expect.stringContaining('麥克風權限') });
  });

  it('App 進背景暫停、回前景繼續', () => {
    const { n, calls, emit } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    v.enableWake(() => {});
    v.setForeground(false);
    expect(v.status()).toEqual({ kind: 'paused' });
    emit({ type: 'end' });
    tm.advance(60_000);
    expect(calls).toEqual(['start:wake', 'cancel']);
    v.setForeground(true);
    expect(calls.at(-1)).toBe('start:wake');
  });
});

describe('語音輸入', () => {
  it('先停掉喚醒聆聽，聽完一句送出，再回到喚醒聆聽', () => {
    const { n, calls, emit } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    v.enableWake(() => {});
    const got: string[] = [];
    const partials: string[] = [];
    v.dictate({ onFinal: (t) => got.push(t), onPartial: (p) => partials.push(p) });
    expect(calls).toEqual(['start:wake', 'cancel', 'start:dictate']);
    emit({ type: 'partial', text: '買' });
    expect(v.status()).toEqual({ kind: 'dictate', partial: '買' });
    emit({ type: 'final', text: '買牛奶 ' }, { type: 'end' });
    expect(got).toEqual(['買牛奶']);
    expect(partials).toEqual(['買']);
    tm.advance(RESTART_MS);
    expect(calls.at(-1)).toBe('start:wake');
  });

  it('接續聆聽：5 秒內沒開口就結束', () => {
    const { n, calls } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    v.enableWake(() => {});
    let nothing = 0;
    v.dictate({ onFinal: () => {}, onNothing: () => { nothing++; } }, { followUp: true });
    tm.advance(5000);
    expect(nothing).toBe(1);
    tm.advance(RESTART_MS);
    expect(calls.at(-1)).toBe('start:wake');
  });

  it('接續聆聽：開口後不受 5 秒限制', () => {
    const { n, emit } = fakeNative();
    const tm = fakeTimers();
    const v = createVoiceController(n, tm);
    const got: string[] = [];
    v.dictate({ onFinal: (t) => got.push(t) }, { followUp: true });
    emit({ type: 'partial', text: '冷氣' });
    tm.advance(8000);
    emit({ type: 'final', text: '冷氣清洗好了' }, { type: 'end' });
    expect(got).toEqual(['冷氣清洗好了']);
    expect(v.status()).toEqual({ kind: 'off' });
  });
});
