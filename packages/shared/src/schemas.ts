import { z } from 'zod';
import { INVITE_CODE_LENGTH } from './invitation';
import { MODULE_KEYS } from './modules';

const email = z.string().trim().toLowerCase().email('請輸入正確的 Email');
const displayName = z.string().trim().min(1, '請輸入稱呼').max(20, '稱呼最多 20 字');

export const registerSchema = z.object({
  email,
  password: z.string().min(8, '密碼至少 8 碼').max(72, '密碼最多 72 碼'),
  displayName,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({ email, password: z.string().min(1, '請輸入密碼') });
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(1) });

export const createHouseholdSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, '請輸入家庭名稱').max(30, '家庭名稱最多 30 字'),
  modules: z.array(z.enum(MODULE_KEYS)).optional(),
});
export type CreateHouseholdInput = z.infer<typeof createHouseholdSchema>;

export const updateHouseholdSchema = z.object({
  name: z.string().trim().min(1, '請輸入家庭名稱').max(30, '家庭名稱最多 30 字'),
});

export const createInvitationSchema = z.object({ role: z.enum(['Admin', 'Member']).default('Member') });

export const acceptInvitationSchema = z.object({ displayName: displayName.optional() });

export const inviteCodeParam = z.string().length(INVITE_CODE_LENGTH);

export const updateMemberSchema = z.object({ role: z.enum(['Admin', 'Member']) });

export const toggleModuleSchema = z.object({ isEnabled: z.boolean() });

/** RFC 7807 錯誤格式；errors 依欄位回傳中文訊息 */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  errors?: Record<string, string[]>;
  /** 409 衝突時的伺服器版本 */
  server?: unknown;
}

export function zodToFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    (out[key] ??= []).push(issue.message);
  }
  return out;
}
