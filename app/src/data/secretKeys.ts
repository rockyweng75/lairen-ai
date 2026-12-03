/**
 * 機密鍵名（#56）：這些只能透過 secrets.ts／secure 讀寫，存在加密區；一般快取（persist）遇到會丟錯。
 * - device.keys：裝置私鑰與公鑰；device.personalKey：這台自己的個人帳金鑰（原本放在 profile 裡）
 * - device.identity：裝置身分金鑰（#59；硬體只存別名與公鑰，軟體存 P-256 私鑰）
 * - household.<id>：家庭金鑰環、同步權杖、個人帳金鑰環、配對碼、待完成的換金鑰
 * - ai.online、life.keys：使用者自備金鑰；gdrive.auth：雲端硬碟授權；life.entitlement：購買憑證（PR #54）
 * - keyshare：金鑰分享設定（要分享的服務、指紋的鹽）；keyshare.in：家人分享給這台的金鑰（#93）
 * - circles：親友圈金鑰環、圈私鑰、各家唯讀權杖與我的申請（#95）
 * - diag.log、diag.aliases：診斷日誌與代號對照表（#86；不是機密，但放加密區讓它不論安全等級一律加密）
 * - lock.pin：模組上鎖的 App 內 PIN 雜湊＋鹽與錯誤冷卻（#94）
 */
export const SECRET_EXACT = ['device.keys', 'device.personalKey', 'device.identity', 'ai.online', 'life.keys', 'gdrive.auth', 'life.entitlement', 'diag.log', 'diag.aliases', 'lock.pin', 'keyshare', 'keyshare.in', 'circles'] as const;
export const SECRET_PREFIXES = ['household.'] as const;

export const isSecretKey = (key: string) => (SECRET_EXACT as readonly string[]).includes(key) || SECRET_PREFIXES.some((p) => key.startsWith(p));

/** 使用者自備金鑰：網頁版預設只存本次工作階段 */
export const BYOK_KEYS = ['ai.online', 'life.keys', 'keyshare.in'] as const;
export const isByokKey = (key: string) => (BYOK_KEYS as readonly string[]).includes(key);
