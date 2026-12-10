import { LIFE_SOURCES, LEGAL_CONSENT_KEY, needsConsent, isConsentUpdate, docsNeedingConsent, type ConsentRecord, type ConsentVersions, type ConsentDoc } from '@home/shared';
import { useEffect, useState } from 'react';
import { LEGAL_DOCS } from './legal/docs.generated';
import licenseData from './legal/licenses.json';
import { persist } from './persist';

/**
 * 使用聲明、法律文件與開放原始碼授權清單（#90）。
 * 同意紀錄只存在這台裝置（persist `legal.consent`）：不寫變更紀錄、不同步、不放進邀請或備份碼；離開家庭也保留。
 */

export type LegalDocId = 'terms' | 'privacy' | 'license';
export const LEGAL_DOC_IDS: LegalDocId[] = ['terms', 'privacy', 'license'];
export const legalDoc = (id: LegalDocId) => LEGAL_DOCS[id];
export const isLegalDocId = (v: unknown): v is LegalDocId => typeof v === 'string' && (LEGAL_DOC_IDS as string[]).includes(v);

/** 目前需要同意的文件版本 */
export const CURRENT_CONSENT: ConsentVersions = {
  terms: LEGAL_DOCS.terms.version, privacy: LEGAL_DOCS.privacy.version,
  // issue 112：新增資料分享對象的次版本也要重新同意（front matter reconsent）
  reconsent: { terms: (LEGAL_DOCS.terms as { reconsent?: string }).reconsent, privacy: (LEGAL_DOCS.privacy as { reconsent?: string }).reconsent },
};

/** 使用聲明的重點條列（首次開啟畫面；全文在「服務條款」「隱私權政策」） */
export const CONSENT_SUMMARY: string[] = [
  '免費、不需要帳號：資料只存在你家的裝置，以及你自己選的同步位置（端對端加密）。',
  '開發者沒有伺服器存放你的資料，無法幫你找回資料，請自行備份（家人裝置同步、加密匯出家庭金鑰）。',
  '天氣、油價、車班、停班課、發票號碼等生活資訊來自公開資料，僅供參考，以官方公告為準；本 App 為非官方 App，與各資料提供機關無關。',
  '本 App 依現狀提供；資料遺失、提醒延誤、公開資料錯誤、AI 與第三方服務造成的損失，開發者不負賠償責任（故意或重大過失除外），求償請先透過回報問題聯絡。',
  'AI 建議與自動辨識可能有錯，一律經你確認才寫入；稅費、保險、繳費提醒不構成財務或法律建議。',
  '線上 AI 預設關閉；你自備金鑰開啟後才會送出這句話與物品名稱（不送親友圈資料、金鑰與目前位置），費用依各服務條款由你自負。',
  '親友圈只把你標記的物品名稱與狀態分享給你加入的其他家庭；借用、贈送是家庭之間的約定，開發者不是當事人，不負物品損壞或糾紛責任。',
  '自備金鑰可選擇加密分享給家人（用量算在你的帳號）；模組上鎖與 App 內 PIN 只存在這台裝置。',
  '不追蹤、沒有廣告；回報問題只在你預覽並按下送出後才傳送。',
  '程式依非商業授權（PolyForm Noncommercial 1.0.0）提供，禁止商業使用。',
];

// ── 同意狀態（整個 App 共用一份，Gate 與使用聲明畫面都看這裡）──────────────
type ConsentState = { loaded: false } | { loaded: true; record: ConsentRecord | null };
let state: ConsentState = { loaded: false };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** 讀取這台裝置的同意紀錄（讀不到、格式壞掉都當作沒同意） */
export function loadConsent(): Promise<void> {
  if (state.loaded) return Promise.resolve();
  loading ??= persist.read<ConsentRecord>(LEGAL_CONSENT_KEY)
    .then((r) => (r ?? null), () => null)
    .then((record) => { state = { loaded: true, record }; loading = null; emit(); });
  return loading;
}

/** 寫入同意紀錄（只在這台裝置） */
export async function saveConsent(record: ConsentRecord): Promise<void> {
  await persist.write(LEGAL_CONSENT_KEY, record);
  state = { loaded: true, record };
  emit();
}

/** 測試用：重設記憶體中的狀態 */
export function resetConsentState() {
  state = { loaded: false };
  loading = null;
  emit();
}

export interface ConsentView {
  /** 還在讀 */
  loading: boolean;
  /** 需要顯示使用聲明 */
  needed: boolean;
  /** 曾同意過，因主版本更新要重新同意 */
  updated: boolean;
  /** 需要（重新）同意的文件 */
  docs: ConsentDoc[];
  record: ConsentRecord | null;
}

export function consentView(s: ConsentState = state, current: ConsentVersions = CURRENT_CONSENT): ConsentView {
  if (!s.loaded) return { loading: true, needed: false, updated: false, docs: [], record: null };
  return { loading: false, needed: needsConsent(s.record, current), updated: isConsentUpdate(s.record, current), docs: docsNeedingConsent(s.record, current), record: s.record };
}

export function useConsent(): ConsentView {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    void loadConsent();
    return () => { listeners.delete(l); };
  }, []);
  return consentView();
}

/** 還沒同意時可以停留的區域：使用聲明本身、文件全文、回報問題 */
export const CONSENT_FREE_AREAS = ['consent', 'legal', 'feedback'];

/**
 * 使用聲明的導向：需要同意且不在允許的區域 → `/consent`；不需要同意卻停在 `/consent` → null（交給一般導向）。
 * 首次設定（onboarding）與加入家庭都在使用聲明之後，所以「未同意不能進首次設定」。
 */
export function consentRedirect(needed: boolean, area: string | undefined): string | null {
  if (!needed) return null;
  return CONSENT_FREE_AREAS.includes(area ?? '') ? null : '/consent';
}

// ── 開放原始碼授權清單 ─────────────────────────────────────────────

export interface LicensePackage {
  name: string;
  version: string;
  license: string;
  kind: 'permissive' | 'weak' | 'strong' | 'unknown';
  workspaces: string[];
  textId: string | null;
}

export const LICENSE_PACKAGES = (licenseData as { packages: LicensePackage[] }).packages;
const LICENSE_TEXTS = (licenseData as { texts: Record<string, string> }).texts;
export const licenseTextOf = (p: LicensePackage): string | null => (p.textId ? LICENSE_TEXTS[p.textId] ?? null : null);

/** 搜尋套件名稱或授權（不分大小寫，空白分隔多個關鍵字都要符合） */
export function searchLicenses(list: LicensePackage[], query: string): LicensePackage[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((p) => {
    const hay = `${p.name} ${p.version} ${p.license}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// ── 公開資料來源與授權（依 @home/shared LIFE_SOURCES 現有出處）───────────────

export interface DataSourceLicense { id: string; name: string; provider: string; license: string; licenseName: string; licenseUrl: string | null; attributionText?: string; processing: string; checkedAt: string; active: boolean; docs: string[] }

/** 生活資訊等公開資料（issue 100：一律讀 LIFE_SOURCES）：同一提供者與授權合併成一列；權杖端點不列 */
export function dataSourceLicenses(): DataSourceLicense[] {
  const rows: DataSourceLicense[] = [];
  for (const s of Object.values(LIFE_SOURCES)) {
    if (s.id === 'tdxToken') continue;
    const same = rows.find((r) => r.provider === s.provider && r.license === s.license);
    if (same) {
      same.name += `、${s.name}`;
      if (!same.processing.includes(s.processing)) same.processing += `；${s.processing}`;
      for (const d of s.docs) if (!same.docs.includes(d)) same.docs.push(d);
      same.active ||= s.active;
      continue;
    }
    rows.push({ id: s.id, name: s.name, provider: s.provider, license: s.license, licenseName: s.licenseName, licenseUrl: s.licenseUrl, attributionText: s.attributionText?.replace('{year}', String(new Date().getFullYear())), processing: s.processing, checkedAt: s.checkedAt, active: s.active, docs: [...s.docs] });
  }
  // 內建在程式裡的資料（執行時不抓）
  rows.push({ id: 'traStations', name: '台鐵車站清單（內建）', provider: '國營臺灣鐵路公司（政府資料開放平臺 33425「臺鐵車站基本資料集」）', license: '政府資料開放授權條款第 1 版', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', processing: '內建在 App 裡供選車站，執行時不連線', checkedAt: LIFE_SOURCES.tdxTimetable.checkedAt, active: true, docs: ['https://data.gov.tw/dataset/33425'] });
  return rows;
}
