/** 家庭至少保留一位 Admin（降級、移除、離開時檢查） */
export type Role = 'Admin' | 'Member';
export const ROLES: readonly Role[] = ['Admin', 'Member'];

export interface MemberLike {
  userId: string;
  role: Role;
}

export type MembershipChange =
  | { kind: 'changeRole'; userId: string; role: Role }
  | { kind: 'remove'; userId: string }
  | { kind: 'leave'; userId: string };

/** 回傳阻擋原因；允許時回傳 null */
export function checkAdminRetention(members: MemberLike[], change: MembershipChange): string | null {
  const target = members.find((m) => m.userId === change.userId);
  if (!target) return '找不到這位成員';
  const after = members
    .map((m) => {
      if (m.userId !== change.userId) return m;
      if (change.kind === 'changeRole') return { ...m, role: change.role };
      return null;
    })
    .filter((m): m is MemberLike => m !== null);
  if (after.length === 0) return null; // 最後一位成員離開：家庭一併封存，由呼叫端處理
  if (!after.some((m) => m.role === 'Admin')) {
    if (change.kind === 'leave') return '你是唯一的管理者，請先指定另一位管理者再離開';
    if (change.kind === 'remove') return '不能移除唯一的管理者';
    return '家庭至少要有一位管理者';
  }
  return null;
}
