import { fromBase64Url, toBase64Url } from './crypto';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';

/** 同步方式設定（存在每台裝置，跟著邀請碼給家人） */
export type SyncConfig =
  /** #105 alt：外出用的外網位址（家裡網路連不上時自動改用） */
  | { kind: 'relay'; url: string; token: string; alt?: string }
  | { kind: 'gdrive'; folderId: string }
  | { kind: 'lan' };

/** QR Code／邀請連結內容：家庭 id、名稱、金鑰、同步方式 */
export interface InvitePayload {
  v: 1;
  householdId: string;
  name: string;
  key: string;
  /** 目前金鑰版本與所有舊金鑰（換過金鑰的家庭，新成員才讀得到舊資料） */
  epoch?: number;
  keys?: Record<number, string>;
  sync: SyncConfig | null;
  /** 「加入我的另一台裝置」：沿用這位成員，並附一次性配對碼（只在 QR，不寫進紀錄） */
  member?: string;
  pair?: string;
  /** #57：有效期限（ISO，產生後 15 分鐘）；舊版 App 產生的沒有 */
  exp?: string;
  /** #57：一次性識別（加入時寫在新成員資料；同一個 nonce 已有人用過就拒絕） */
  nonce?: string;
  /** #59：信任的自架環境延長的邀請（最長 24 小時）；沒有＝15 分鐘 */
  long?: true;
}

const PREFIX = 'homeinv1:';

export function encodeInvite(p: InvitePayload): string {
  return PREFIX + toBase64Url(utf8ToBytes(JSON.stringify(p)));
}

export function decodeInvite(text: string): InvitePayload | null {
  const s = text.trim();
  const i = s.indexOf(PREFIX);
  if (i < 0) return null;
  try {
    const p = JSON.parse(bytesToUtf8(fromBase64Url(s.slice(i + PREFIX.length).split(/[\s"'<>]/)[0]))) as InvitePayload;
    if (p.v !== 1 || !p.householdId || !p.key) return null;
    return p;
  } catch {
    return null;
  }
}
