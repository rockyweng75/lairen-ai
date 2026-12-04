import { describe, expect, it } from 'vitest';
import {
  aiTaskLabel, aiTaskRoute, aiTaskState, GUIDES, guideById, guideForProvider, guideState, guideStateLabel, ONLINE_PROVIDERS, visibleGuides,
  type GuideStatusInput, type OnlineProvider,
} from '../src';

const base: GuideStatusInput = {
  ownOnline: null, sharedOnline: null, ownLife: { cwa: false, tdx: false, openMeteo: false }, lifeSharedBy: {}, waiting: {},
  sync: null, carrier: false, members: 1, sharing: 0, circles: 0, locked: () => false,
};

describe('#144 教學內容', () => {
  it('每篇必填欄位齊全、id 不重複、日期格式正確', () => {
    expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length);
    for (const g of GUIDES) {
      expect(g.title && g.summary).toBeTruthy();
      expect(g.steps.length).toBeGreaterThan(0);
      expect(g.minutes).toBeGreaterThan(0);
      expect(g.needs.length).toBeGreaterThan(0);
      expect(g.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(g.settingsHref.startsWith('/')).toBe(true);
      for (const s of g.steps) expect(s.text.trim()).not.toBe('');
    }
  });
  it('外部連結一律 https', () => {
    for (const g of GUIDES) for (const l of g.links) expect(l.url).toMatch(/^https:\/\/[^\s]+$/);
  });
  it('每個線上模型供應商都有教學，申請網址與 ONLINE_PROVIDERS 一致', () => {
    for (const p of Object.keys(ONLINE_PROVIDERS) as OnlineProvider[]) {
      const g = guideById(guideForProvider(p));
      expect(g?.group).toBe('ai');
      const url = ONLINE_PROVIDERS[p].keyUrl;
      if (url) expect(g!.links.map((l) => l.url)).toContain(url);
    }
  });
  it('教學不含真實金鑰樣式（只有開頭範例）', () => {
    const text = JSON.stringify(GUIDES);
    expect(text).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
    expect(text).not.toMatch(/sk-[0-9A-Za-z]{20,}/);
  });
  it('AI 教學提醒可分享給家人；共用金鑰教學寫明不可分享的金鑰', () => {
    for (const g of GUIDES.filter((x) => x.group === 'ai')) expect(g.notes.join()).toContain('家人共用金鑰');
    expect(guideById('keyShare')!.notes.join()).toContain('家庭金鑰、個人帳金鑰、同步權杖不能分享');
  });
  it('需要模組的教學只在模組開啟時列出', () => {
    const none = visibleGuides(() => false).map((g) => g.id);
    expect(none).not.toContain('cwa');
    expect(none).not.toContain('carrier');
    expect(none).toContain('gemini');
    expect(visibleGuides(() => true)).toHaveLength(GUIDES.length);
  });
});

describe('#144 設定狀態', () => {
  it('自己的線上模型只標在該供應商', () => {
    const s = { ...base, ownOnline: 'claude' as const };
    expect(guideState('claude', s)).toEqual({ kind: 'set' });
    expect(guideState('gemini', s)).toEqual({ kind: 'unset' });
  });
  it('家人分享的算已設定；自己有設定時以自己的為準', () => {
    const s = { ...base, sharedOnline: { provider: 'gemini' as const, by: '爸爸' } };
    expect(guideState('gemini', s)).toEqual({ kind: 'shared', by: '爸爸' });
    expect(guideStateLabel(guideState('gemini', s))).toBe('已設定（爸爸分享）');
    expect(guideState('gemini', { ...s, ownOnline: 'openai' })).toEqual({ kind: 'unset' });
  });
  it('生活資訊：自己的 ＞ 分享的 ＞ 等待分享', () => {
    expect(guideState('cwa', { ...base, ownLife: { ...base.ownLife, cwa: true }, lifeSharedBy: { cwa: '媽媽' } })).toEqual({ kind: 'set' });
    expect(guideState('cwa', { ...base, lifeSharedBy: { cwa: '媽媽' } })).toEqual({ kind: 'shared', by: '媽媽' });
    expect(guideStateLabel(guideState('tdx', { ...base, waiting: { tdx: '媽媽' } }))).toBe('等待媽媽分享');
  });
  it('模組上鎖時只顯示已上鎖', () => {
    const s = { ...base, ownLife: { cwa: true, tdx: true, openMeteo: true }, locked: (m: string) => m === 'life' };
    expect(guideState('cwa', s)).toEqual({ kind: 'locked' });
    expect(guideState('gemini', s)).toEqual({ kind: 'unset' });
  });
  it('同步、邀請、共用、親友圈、載具', () => {
    expect(guideState('drive', { ...base, sync: 'gdrive' }).kind).toBe('set');
    expect(guideState('relay', { ...base, sync: 'gdrive' }).kind).toBe('unset');
    expect(guideState('invite', { ...base, members: 2 }).kind).toBe('set');
    expect(guideState('keyShare', { ...base, sharing: 1 }).kind).toBe('set');
    expect(guideState('circles', { ...base, circles: 1 }).kind).toBe('set');
    expect(guideState('carrier', { ...base, carrier: true }).kind).toBe('set');
  });
});

describe('#144 首頁「設定 AI 助手」任務', () => {
  const none = { ownOnline: false, sharedOnline: false, waitingBy: null, localAvailable: false };
  it('自己的、家人分享的、本機 AI 可用，任一成立就算完成', () => {
    expect(aiTaskState({ ...none, ownOnline: true })).toEqual({ kind: 'done' });
    expect(aiTaskState({ ...none, sharedOnline: true })).toEqual({ kind: 'done' });
    expect(aiTaskState({ ...none, localAvailable: true })).toEqual({ kind: 'done' });
  });
  it('關閉使用分享（sharedOnline=false）且沒有其他來源：待辦，去 Gemini 教學', () => {
    const st = aiTaskState(none);
    expect(st).toEqual({ kind: 'todo' });
    expect(aiTaskLabel(st)).toBe('設定 AI 助手');
    expect(aiTaskRoute(st)).toBe('/guides/gemini');
  });
  it('等待家人分享：顯示等待，去家人共用金鑰', () => {
    const st = aiTaskState({ ...none, waitingBy: '爸爸' });
    expect(aiTaskLabel(st)).toBe('等待爸爸分享 AI 金鑰');
    expect(aiTaskRoute(st)).toBe('/key-share');
  });
});
