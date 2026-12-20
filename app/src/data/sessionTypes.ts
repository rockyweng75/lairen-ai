// 工作階段（SessionProvider）對外的型別；實作在 session.tsx
import type { BackupPart, DeviceTrust, DirectPayload, HouseholdSecurityRule, KeyShareService, MessageLike, MessageSeal, ModuleKey, Op, RelaySigner, Role } from '@home/shared';
import type { EntryFields } from '../modules/ledger/data';
import type { Mutation } from './mutations';
import type { RelaySignState } from './relayAuth';
import type { IdentityHooks } from './secrets';
import type { SyncState } from './sync';
import type { HouseholdSecret, SyncStatusInfo } from './syncManager';

export type Status = 'loading' | 'noHousehold' | 'ready';


export interface MemberView {
  id: string;
  displayName: string;
  role: Role;
}

export interface Session {
  status: Status;
  /** 目前使用者（這台裝置的成員） */
  me: MemberView | null;
  household: { id: string; name: string; role: Role } | null;
  /** 本機資料（由變更紀錄套用而來） */
  sync: SyncState;
  deviceId: string | null;
  /** 寫入：產生變更紀錄、套用、保存 */
  mutate: (m: Mutation) => void;
  createHousehold: (input: { name: string; displayName: string; modules: ModuleKey[]; spaces: string[]; items: string[] }) => Promise<void>;
  /** 離開家庭：清除這台裝置上的資料 */
  leaveHousehold: () => Promise<void>;
  /** 取出全部變更紀錄（同步管道與匯出用） */
  allOps: () => Promise<Op[]>;
  /** 收到其他裝置的紀錄 */
  receiveOps: (ops: Op[]) => Promise<number>;
  /** 同步設定與狀態 */
  secret: HouseholdSecret | null;
  syncStatus: SyncStatusInfo;
  syncNow: () => Promise<void>;
  /** 設定家裡的同步中繼 */
  /** issue 105 opts.pair：掃中繼設定網頁 QR 的一次性配對碼（代替管理密碼）；opts.alt：外出用的外網位址 */
  configureRelay: (url: string, adminSecret?: string, opts?: { pair?: string; alt?: string }) => Promise<void>;
  /** issue 105 改這台裝置記住的外網位址（空字串＝移除） */
  setRelayAlt: (alt: string) => Promise<void>;
  /** 連結 Google 雲端硬碟資料夾（先登入 Google）；folder 為 null 時建立新資料夾 */
  configureDrive: (folderId: string | null) => Promise<{ name: string }>;
  disableSync: () => Promise<void>;
  /** 能不能出示邀請（已設定同步） */
  canInvite: boolean;
  /** 產生新的邀請碼（QR Code 內容，#57：15 分鐘有效、一次性；#59 信任的自架環境可延長到 24 小時）；尚未設定同步時為 null */
  newInviteCode: (ttlMs?: number) => { code: string; exp: string; nonce: string } | null;
  /** 「加入我的另一台裝置」的 QR Code 內容（附 10 分鐘有效的一次性配對碼）；尚未設定同步時為 null */
  deviceInviteCode: () => Promise<string | null>;
  /** 用邀請碼加入家庭 */
  joinWithInvite: (code: string, displayName: string) => Promise<void>;
  /** 加密匯出家庭金鑰（#56）：通關密語加密的備份碼（換手機用；不含裝置私鑰） */
  /** issue 112 parts：擁有者勾選要放入的項目（自備金鑰、親友圈） */
  exportBackup: (passphrase: string, parts?: BackupPart[]) => Promise<string>;
  /** 用備份碼還原：以同一位成員加入，收下個人帳金鑰 */
  restoreFromBackup: (code: string, passphrase: string) => Promise<void>;
  /** 個人帳加密與解密（金鑰只在這台裝置） */
  sealPersonal: (value: EntryFields) => string;
  openPersonal: (sealed: string) => EntryFields | null;
  /** issue 104-A 私訊：逐裝置封裝給對話雙方（含本人其他裝置）；對方沒有可用裝置時回傳錯誤訊息 */
  sealDirect: (payload: DirectPayload) => { seals: Record<string, MessageSeal>; fromPub: string } | string;
  /** 解開給這台的私訊；不是給這台、寄件裝置不可信、解不開回傳 null */
  openDirect: (m: MessageLike) => DirectPayload | null;
  /** 只有本人看得到的資料（例：用車預約的備註），同一把個人金鑰 */
  sealPrivate: (value: unknown) => string;
  openPrivate: <T>(sealed: string) => T | null;
  /** 移除成員；有設定同步時一併更換家庭金鑰與中繼權杖（#52） */
  removeMember: (memberId: string) => Promise<RotationResult & { rotated: boolean; missingDevices: string[] }>;
  /**
   * 移除本人的另一台裝置並輪換個人帳金鑰（#45）；missing＝沒拿到新金鑰、需要重新配對的本人裝置。
   * rotateHousehold（預設 true，需有同步設定）：一併更換全家的家庭金鑰與同步權杖（#52）
   */
  removeMyDevice: (deviceId: string, opts?: { rotateHousehold?: boolean }) => Promise<RotationResult & { missing: string[] }>;
  /** 這台裝置已被本人的其他裝置移除 */
  deviceRevoked: boolean;
  /** 各裝置最後送來變更的時間（裝置 id → ISO） */
  lastSeenByDevice: () => Record<string, string>;
  /** #93 開始／停止把這台的某把金鑰分享給家人（逐裝置封裝） */
  setKeyShare: (service: KeyShareService, on: boolean) => Promise<void>;
  /** #93 這台使用／不使用家人分享的金鑰 */
  setKeyShareOptOut: (optOut: boolean) => Promise<void>;
  /** #59「最高」等級：在安全晶片產生並發布身分金鑰、降級時刪除；沒有家庭時為 undefined */
  identityHooks: IdentityHooks | undefined;
  /** #59 同步中繼的裝置簽章：狀態、「只接受簽章」、核准新裝置（只有自架中繼） */
  /** #59 目前的中繼裝置簽章（已登記才有）；親友圈發布也要簽 */
  relaySigner: () => RelaySigner | null;
  relaySign: { state: () => Promise<RelaySignState>; setSignedOnly: (on: boolean) => Promise<void>; approve: (deviceId: string) => Promise<void>; remove: (deviceId: string) => Promise<void> } | null;
  /** #59 全家共用的安全規則與這台的自架判斷 */
  householdSecurity: {
    rule: HouseholdSecurityRule;
    /** 這台的同步目的地算自架（私有網段或標記為自架） */
    selfHost: boolean;
    /** 信任的自架環境在這台生效 */
    trustedActive: boolean;
    /** 這台標記為自架（主機名稱網址） */
    marked: boolean;
    setMarked: (on: boolean) => Promise<void>;
    /** 回傳錯誤訊息或 null */
    setRule: (patch: Partial<HouseholdSecurityRule>) => string | null;
    /** 全家裝置的硬體證明狀態（有網路時一併查撤銷清單） */
    trust: () => Promise<DeviceTrust[]>;
    /** 自動調整的通知（網址改成公網時關閉信任的自架環境、基本等級回到標準） */
    notice: string | null;
    clearNotice: () => void;
  };
}

/** 換家庭金鑰的結果：收到新金鑰的裝置（給使用者核對）、沒有公鑰的成員、是否還在等連線完成 */
export interface RotationResult {
  householdRotated: boolean;
  recipients: string[];
  missingMembers: string[];
  pending: boolean;
}
