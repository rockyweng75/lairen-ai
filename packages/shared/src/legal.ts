/**
 * 使用聲明（#90）：服務條款＋隱私權政策的同意紀錄與版本比對。
 * 同意紀錄只存在裝置（`legal.consent`），不寫變更紀錄、不同步；離開家庭也保留（同意的是這台裝置的使用者）。
 * 文件主版本（semver 第一碼）變了才需要重新同意，小修正（1.0.0 → 1.0.1、1.1.0）不提示。
 * 例外（#112）：次版本新增了資料分享對象（例：親友圈、家人共用金鑰）時，文件 front matter 寫 `reconsent: x.y.z`，
 * 同意的版本比它舊就要重新同意（不必為此跳主版本）。
 */

/** 本機鍵名（persist，只在這台裝置） */
export const LEGAL_CONSENT_KEY = 'legal.consent';

/** 需要同意的文件 */
export type ConsentDoc = 'terms' | 'privacy';
export const CONSENT_DOCS: readonly ConsentDoc[] = ['terms', 'privacy'];

export interface ConsentVersions {
  terms: string;
  privacy: string;
  /** 各文件「同意版本低於這個就要重新同意」（新增資料分享對象的次版本，#112） */
  reconsent?: Partial<Record<ConsentDoc, string>>;
}

export interface ConsentRecord {
  terms: string;
  privacy: string;
  /** 同意時間（ISO） */
  at: string;
}

/** 主版本號；格式不對回傳 null */
export function majorOf(version: unknown): number | null {
  if (typeof version !== 'string') return null;
  const m = /^\s*v?(\d+)(?:\.\d+){0,2}\s*$/.exec(version);
  return m ? Number(m[1]) : null;
}

/** 完整版本號 [主, 次, 修訂]（缺的補 0）；格式不對回傳 null */
export function versionParts(version: unknown): [number, number, number] | null {
  if (typeof version !== 'string') return null;
  const m = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?\s*$/.exec(version);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}
/** a < b 回傳負數、相同 0、a > b 正數；格式不對當作最舊 */
export function compareVersion(a: unknown, b: unknown): number {
  const x = versionParts(a) ?? [-1, 0, 0];
  const y = versionParts(b) ?? [-1, 0, 0];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** 讀回來的值是不是合法的同意紀錄（壞掉或舊格式一律當作沒同意） */
export function isConsentRecord(v: unknown): v is ConsentRecord {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return majorOf(r.terms) != null && majorOf(r.privacy) != null && typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at));
}

/** 哪些文件需要（重新）同意：沒有紀錄、紀錄壞掉、主版本比同意時新、或同意的版本比 reconsent 舊 */
export function docsNeedingConsent(record: unknown, current: ConsentVersions): ConsentDoc[] {
  if (!isConsentRecord(record)) return [...CONSENT_DOCS];
  return CONSENT_DOCS.filter((d) => {
    const now = majorOf(current[d]);
    const agreed = majorOf(record[d]);
    if (now == null) return false; // 目前文件版本格式錯誤：不擋使用者（測試會擋版本格式）
    if (agreed == null || now > agreed) return true;
    const min = current.reconsent?.[d];
    return !!min && versionParts(min) != null && compareVersion(record[d], min) < 0;
  });
}

/** 是否需要顯示使用聲明 */
export function needsConsent(record: unknown, current: ConsentVersions): boolean {
  return docsNeedingConsent(record, current).length > 0;
}

/** 曾經同意過、但因為主版本更新（或新增分享對象）要重新同意（畫面文字不同：「條款已更新」） */
export function isConsentUpdate(record: unknown, current: ConsentVersions): boolean {
  return isConsentRecord(record) && needsConsent(record, current);
}

/** 按下「同意並繼續」：沒勾核取方塊不能產生紀錄 */
export function acceptConsent(checked: boolean, current: ConsentVersions, now: Date = new Date()): ConsentRecord | null {
  if (!checked) return null;
  return { terms: current.terms, privacy: current.privacy, at: now.toISOString() };
}
