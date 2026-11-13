import type { ModuleKey } from './modules';
import type { Role } from './membership';

export interface UserDto { id: string; email: string; displayName: string }
export interface AuthResponse { accessToken: string; refreshToken: string; user: UserDto }
export interface HouseholdDto { id: string; name: string; role: Role }
export interface CurrentHouseholdResponse { household: HouseholdDto | null }
export interface InvitationDto { id: string; code: string; role: Role; expiresAt: string }
export interface InvitationPreview { householdName: string; role: Role; expiresAt: string }
export interface MemberDto { id: string; userId: string; displayName: string; email: string; role: Role; isMe: boolean }
export interface ModuleDto { key: ModuleKey; name: string; isEnabled: boolean; required: boolean; comingSoon: boolean; sortOrder: number }

/** GET /sync?since= 的回應；changes 依實體分組，含軟刪除 */
export interface SyncResponse {
  cursor: string;
  changes: Record<string, Array<Record<string, unknown> & { id: string; updatedAt: string; isDeleted: boolean }>>;
}

/** Socket.IO /household 事件 */
export interface ChangedEvent { entity: string; id: string }
