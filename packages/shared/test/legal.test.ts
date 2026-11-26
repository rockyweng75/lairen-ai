import { describe, expect, it } from 'vitest';
import { acceptConsent, docsNeedingConsent, isConsentRecord, isConsentUpdate, majorOf, needsConsent } from '../src';

const v1 = { terms: '1.0.0', privacy: '1.0.0' };
const rec = (terms: string, privacy: string) => ({ terms, privacy, at: '2026-11-26T08:00:00.000Z' });

describe('使用聲明版本比對（#90）', () => {
  it('主版本號', () => {
    expect(majorOf('1.0.0')).toBe(1);
    expect(majorOf('2.3')).toBe(2);
    expect(majorOf('v3')).toBe(3);
    expect(majorOf('一版')).toBeNull();
    expect(majorOf(undefined)).toBeNull();
  });

  it('沒有紀錄或紀錄壞掉 → 兩份文件都要同意', () => {
    expect(docsNeedingConsent(null, v1)).toEqual(['terms', 'privacy']);
    expect(docsNeedingConsent({ terms: '1.0.0' }, v1)).toEqual(['terms', 'privacy']);
    expect(docsNeedingConsent({ ...rec('1.0.0', '1.0.0'), at: '不是日期' }, v1)).toEqual(['terms', 'privacy']);
    expect(needsConsent('亂碼', v1)).toBe(true);
    expect(isConsentUpdate(null, v1)).toBe(false);
  });

  it('同版本、小修正（次版本、修訂號）不重新提示', () => {
    expect(needsConsent(rec('1.0.0', '1.0.0'), v1)).toBe(false);
    expect(needsConsent(rec('1.0.0', '1.0.0'), { terms: '1.0.1', privacy: '1.4.0' })).toBe(false);
  });

  it('主版本更新才重新提示，只列出更新的那份', () => {
    const r = rec('1.0.0', '1.2.0');
    expect(docsNeedingConsent(r, { terms: '1.1.0', privacy: '2.0.0' })).toEqual(['privacy']);
    expect(docsNeedingConsent(r, { terms: '2.0.0', privacy: '2.0.0' })).toEqual(['terms', 'privacy']);
    expect(isConsentUpdate(r, { terms: '2.0.0', privacy: '1.2.0' })).toBe(true);
  });

  it('同意過更新的版本，再降回舊主版本不提示', () => {
    expect(needsConsent(rec('2.0.0', '2.0.0'), v1)).toBe(false);
  });

  it('沒勾「我已閱讀並同意」不能產生同意紀錄', () => {
    expect(acceptConsent(false, v1)).toBeNull();
    const r = acceptConsent(true, v1, new Date('2026-11-26T08:00:00Z'));
    expect(r).toEqual({ terms: '1.0.0', privacy: '1.0.0', at: '2026-11-26T08:00:00.000Z' });
    expect(isConsentRecord(r)).toBe(true);
    expect(needsConsent(r, v1)).toBe(false);
  });
});
