import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

export type LocalAiStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'error' | 'missing';
export interface GenerateResult { text: string; latencyMs: number; error: string | null }
export type DownloadEvent = { type: 'started'; total: number } | { type: 'progress'; downloaded: number } | { type: 'completed' } | { type: 'failed'; message: string };

interface Native {
  setPreview(on: boolean): void;
  getStatus(): Promise<{ status: Exclude<LocalAiStatus, 'missing'>; model: string | null; error?: string }>;
  download(): Promise<boolean>;
  warmup(): Promise<number>;
  generate(system: string, input: string, maxTokens: number): Promise<GenerateResult>;
  addListener(event: 'onDownload', cb: (e: DownloadEvent) => void): EventSubscription;
}

/** 沒有原生模組（網頁、iPhone、Expo Go）時為 null */
const native = requireOptionalNativeModule<Native>('ExpoLocalAi');

export const localAi = {
  /** 這個建置有沒有包含原生模組 */
  present: native != null,
  async getStatus(): Promise<{ status: LocalAiStatus; model: string | null; error?: string }> {
    if (!native) return { status: 'missing', model: null };
    return native.getStatus();
  },
  setPreview(on: boolean) { native?.setPreview(on); },
  download(onEvent: (e: DownloadEvent) => void): Promise<boolean> {
    if (!native) return Promise.resolve(false);
    const sub = native.addListener('onDownload', onEvent);
    return native.download().finally(() => sub.remove());
  },
  warmup(): Promise<number> { return native ? native.warmup() : Promise.resolve(0); },
  generate(system: string, input: string, maxTokens = 256): Promise<GenerateResult> {
    if (!native) return Promise.resolve({ text: '', latencyMs: 0, error: '沒有本機模型' });
    return native.generate(system, input, maxTokens);
  },
};
