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

export interface LocationDto { id: string; name: string; parentId: string | null; sortOrder: number; itemCount: number }

export interface BatchDto {
  id: string; itemId: string; locationId: string | null; expiryDate: string | null; expirySource: 'Manual' | 'AiOcr' | null;
  remaining: number; createdAt: string;
}

export interface AssetDto {
  id: string; itemId: string; locationId: string | null; serialNumber: string | null; purchaseDate: string | null;
  warrantyUntil: string | null; status: 'InUse' | 'Repairing' | 'Disposed' | 'Sold';
}

export interface ItemDto {
  id: string; name: string; trackingType: 'Consumable' | 'Asset'; baseUnit: string;
  conversions: Array<{ unitName: string; factorToBase: number }>;
  safetyStock: number | null; trackExpiry: boolean; defaultLocationId: string | null; tags: string[]; note: string | null;
  stock: number; updatedAt: string;
  /** 設備（單件）摘要 */
  asset?: AssetDto | null;
  missingDocuments?: string[];
  nextDueAt?: string | null;
}

export interface TransactionDto {
  id: string; itemId: string; batchId: string; type: 'In' | 'Use' | 'Discard' | 'Adjust'; quantityBase: number;
  inputQuantity: number; inputUnit: string; reason: string | null; sourceMessageId: string | null; assetEventId: string | null;
  createdAt: string; createdBy: string | null; createdByName: string | null;
}

export interface ItemDetailDto extends ItemDto { batches: BatchDto[]; transactions: TransactionDto[] }

export interface AssetEventDto {
  id: string; assetId: string; type: 'Repair' | 'Maintenance' | 'ConsumableReplace' | 'Dispose' | 'Sell'; eventDate: string;
  description: string; cost: number | null; income: number | null; sourceMessageId: string | null; createdAt: string;
}

export interface ScheduleDto {
  id: string; assetId: string; type: 'Maintenance' | 'ConsumableReplace'; title: string; consumableItemId: string | null;
  intervalDays: number; lastDoneAt: string | null; nextDueAt: string;
}

export interface DocumentDto {
  id: string; assetId: string; type: string; note: string | null; takenAt: string; url: string; thumbnailUrl: string;
}

export interface AssetDetailDto extends ItemDto { events: AssetEventDto[]; schedules: ScheduleDto[]; documents: DocumentDto[] }

export interface OnboardingTasksDto { done: string[]; hidden: boolean }

/** 409 衝突：伺服器版本，用戶端提示「已被其他人修改」 */
export interface ConflictProblem { server: unknown }
