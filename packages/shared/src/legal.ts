/**
 * 使用聲明（#90）：服務條款＋隱私權政策的同意紀錄與版本比對。
 * 同意紀錄只存在裝置（`legal.consent`），不寫變更紀錄、不同步；離開家庭也保留（同意的是這台裝置的使用者）。
 * 文件主版本（semver 第一碼）變了才需要重新同意，小修正（1.0.0 → 1.0.1、1.1.0）不提示。
 */

/** 本機鍵名（persist，只在這台裝置） */
export const LEGAL_CONSENT_KEY = 'legal.consent';

/** 需要同意的文件 */
export type ConsentDoc = 'terms' | 'privacy';
export const CONSENT_DOCS: readonly ConsentDoc[] = ['terms', 'privacy'];

export interface ConsentVersions {
  terms: string;
  privacy: string;
}

export interface ConsentRecord extends ConsentVersions {
  /** 同意時間（ISO） */
  at: string;
}

/** 主版本號；格式不對回傳 null */
export function majorOf(version: unknown): number | null {
  if (typeof version !== 'string') return null;
  const m = /^\s*v?(\d+)(?:\.\d+){0,2}\s*$/.exec(version);
  return m ? Number(m[1]) : null;
}

/** 讀回來的值是不是合法的同意紀錄（壞掉或舊格式一律當作沒同意） */
export function isConsentRecord(v: unknown): v is ConsentRecord {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return majorOf(r.terms) != null && majorOf(r.privacy) != null && typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at));
}

/** 哪些文件需要（重新）同意：沒有紀錄、紀錄壞掉、或主版本比同意時新 */
export function docsNeedingConsent(record: unknown, current: ConsentVersions): ConsentDoc[] {
  if (!isConsentRecord(record)) return [...CONSENT_DOCS];
  return CONSENT_DOCS.filter((d) => {
    const now = majorOf(current[d]);
    const agreed = majorOf(record[d]);
    if (now == null) return false; // 目前文件版本格式錯誤：不擋使用者（測試會擋版本格式）
    return agreed == null || now > agreed;
  });
}

/** 是否需要顯示使用聲明 */
export function needsConsent(record: unknown, current: ConsentVersions): boolean {
  return docsNeedingConsent(record, current).length > 0;
}

/** 曾經同意過、但因為主版本更新要重新同意（畫面文字不同：「條款已更新」） */
export function isConsentUpdate(record: unknown, current: ConsentVersions): boolean {
  return isConsentRecord(record) && needsConsent(record, current);
}

/** 按下「同意並繼續」：沒勾核取方塊不能產生紀錄 */
export function acceptConsent(checked: boolean, current: ConsentVersions, now: Date = new Date()): ConsentRecord | null {
  if (!checked) return null;
  return { terms: current.terms, privacy: current.privacy, at: now.toISOString() };
}
