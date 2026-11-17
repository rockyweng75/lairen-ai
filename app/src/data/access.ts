/**
 * 首次設定「資料存取設定」（issue #34）：只存在這台裝置（`device.access`），不寫進變更紀錄、不同步給家人。
 * 純函式放這裡，畫面在 app/onboarding/create.tsx。
 */
import type { EngineMode } from './assistant';

export type StorageChoice = 'local' | 'gdrive' | 'relay';
export interface AccessChoices {
  /** 資料存在哪裡：先只存在這支手機（預設）／Google 雲端硬碟／家裡自架同步服務 */
  storage: StorageChoice;
  /** 手機權限：開＝現在請求系統權限；關＝用到時再問 */
  camera: boolean;
  notifications: boolean;
  photos: boolean;
  /** AI：只在手機上處理（內建規則＋手機上的模型），預設開 */
  aiLocal: boolean;
  /** AI：允許線上模型（預設關；開啟仍需到助手設定填金鑰） */
  aiOnline: boolean;
}

export const ACCESS_KEY = 'device.access';
/** 完成設定後要帶去的同步設定（只存在裝置，開過一次就清掉） */
export const PENDING_SYNC_KEY = 'onboarding.syncSetup';

export const DEFAULT_ACCESS: AccessChoices = { storage: 'local', camera: false, notifications: false, photos: false, aiLocal: true, aiOnline: false };

/** 助手引擎模式：兩個都關＝只用內建規則（完全不送出、也不用手機上的模型）；其餘自動 */
export function assistantModeFor(c: Pick<AccessChoices, 'aiLocal' | 'aiOnline'>): EngineMode {
  return !c.aiLocal && !c.aiOnline ? 'rules' : 'auto';
}

/** 助手是否使用手機上的模型（Gemini Nano）；沒設定過時預設使用 */
export const deviceModelEnabled = (c: Partial<AccessChoices> | null | undefined) => c?.aiLocal !== false;

/** 完成設定後要開的同步設定畫面；只存在手機時不導 */
export function syncSetupTarget(storage: StorageChoice): string | null {
  return storage === 'gdrive' ? '/household?setup=drive' : storage === 'relay' ? '/household?setup=relay' : null;
}

export const STORAGE_OPTIONS: Array<{ value: StorageChoice; label: string; desc: string }> = [
  { value: 'local', label: '先只存在這支手機', desc: '最簡單；之後邀請家人時再選同步方式' },
  { value: 'gdrive', label: '家人共用：Google 雲端硬碟', desc: '用家人共用的資料夾同步，內容加密，Google 看不到' },
  { value: 'relay', label: '家人共用：家裡自架的同步服務', desc: '有 NAS 或電腦一直開著的家庭，同步最快' },
];
