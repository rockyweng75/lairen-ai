/** 6 碼邀請碼，排除易混淆字元 0/O、1/I/L（data-model §1 Invitation） */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 6;
export const INVITE_TTL_DAYS = 7;

export function generateInviteCode(random: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) code += INVITE_ALPHABET[random(INVITE_ALPHABET.length)];
  return code;
}

/** 使用者輸入正規化：去空白、轉大寫 */
export function normalizeInviteCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export function isValidInviteCode(code: string): boolean {
  if (code.length !== INVITE_CODE_LENGTH) return false;
  return [...code].every((c) => INVITE_ALPHABET.includes(c));
}

export type InvitationState = 'active' | 'used' | 'revoked' | 'expired';

export function invitationState(
  inv: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): InvitationState {
  if (inv.usedAt) return 'used';
  if (inv.revokedAt) return 'revoked';
  if (inv.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'active';
}

export const INVITATION_STATE_MESSAGE: Record<Exclude<InvitationState, 'active'>, string> = {
  used: '這組邀請碼已經使用過了',
  revoked: '這組邀請碼已被撤銷',
  expired: '這組邀請碼已過期，請家人重新產生',
};

export function inviteExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}
