import { describe, expect, it } from 'vitest';
import {
  checkAdminRetention, checkModuleToggle, generateInviteCode, INVITE_ALPHABET, invitationState,
  isValidInviteCode, normalizeInviteCode, registerSchema, zodToFieldErrors,
} from '../src';

describe('邀請碼', () => {
  it('6 碼且不含易混淆字元', () => {
    for (let i = 0; i < 500; i++) {
      const code = generateInviteCode();
      expect(code).toHaveLength(6);
      expect(code).not.toMatch(/[01OIL]/);
      expect(isValidInviteCode(code)).toBe(true);
    }
    expect(INVITE_ALPHABET).not.toMatch(/[01OIL]/);
  });
  it('輸入正規化', () => {
    expect(normalizeInviteCode(' abc-k23 ')).toBe('ABCK23');
    expect(isValidInviteCode('ABC0K2')).toBe(false);
  });
  it('狀態判斷：已用 > 撤銷 > 過期', () => {
    const now = new Date('2026-11-13T00:00:00Z');
    const future = new Date('2026-11-20T00:00:00Z');
    expect(invitationState({ usedAt: null, revokedAt: null, expiresAt: future }, now)).toBe('active');
    expect(invitationState({ usedAt: now, revokedAt: now, expiresAt: future }, now)).toBe('used');
    expect(invitationState({ usedAt: null, revokedAt: now, expiresAt: future }, now)).toBe('revoked');
    expect(invitationState({ usedAt: null, revokedAt: null, expiresAt: now }, now)).toBe('expired');
  });
});

describe('管理者保留', () => {
  const members = [
    { userId: 'a', role: 'Admin' as const },
    { userId: 'b', role: 'Member' as const },
  ];
  it('唯一管理者不能降級、移除、離開', () => {
    expect(checkAdminRetention(members, { kind: 'changeRole', userId: 'a', role: 'Member' })).toMatch('至少');
    expect(checkAdminRetention(members, { kind: 'remove', userId: 'a' })).toMatch('唯一');
    expect(checkAdminRetention(members, { kind: 'leave', userId: 'a' })).toMatch('唯一');
  });
  it('有其他管理者或對象是一般成員時允許', () => {
    expect(checkAdminRetention(members, { kind: 'remove', userId: 'b' })).toBeNull();
    const two = [...members, { userId: 'c', role: 'Admin' as const }];
    expect(checkAdminRetention(two, { kind: 'leave', userId: 'a' })).toBeNull();
  });
  it('最後一位成員離開允許', () => {
    expect(checkAdminRetention([{ userId: 'a', role: 'Admin' }], { kind: 'leave', userId: 'a' })).toBeNull();
  });
});

describe('模組開關', () => {
  it('居家倉管不可停用、未開放模組不可啟用', () => {
    expect(checkModuleToggle('inventory', false)).toMatch('不能停用');
    expect(checkModuleToggle('smarthome', true)).toMatch('尚未開放');
    expect(checkModuleToggle('ledger', false)).toBeNull();
    expect(checkModuleToggle('nope', true)).toMatch('沒有');
  });
});

describe('schema', () => {
  it('欄位錯誤以中文回傳', () => {
    const r = registerSchema.safeParse({ email: 'x', password: '1', displayName: '' });
    expect(r.success).toBe(false);
    if (!r.success) {
      const e = zodToFieldErrors(r.error);
      expect(e.email[0]).toBe('請輸入正確的 Email');
      expect(e.password[0]).toBe('密碼至少 8 碼');
      expect(e.displayName[0]).toBe('請輸入稱呼');
    }
  });
});
