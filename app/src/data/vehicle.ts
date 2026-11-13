import type { RecordLike, VehicleLike } from '@home/shared';
import { getRow, liveRows, type SyncState } from './sync';

export interface VehicleRow extends VehicleLike { model: string; year: number | null; plate: string; isDeleted: boolean; createdAt: string }
export interface VehicleRecordRow extends RecordLike { ledgerEntryId: string; operationId: string; isDeleted: boolean; createdAt: string }

export const vehicles = (s: SyncState) => liveRows<VehicleRow>(s, 'vehicle').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
export const vehicleById = (s: SyncState, id: string) => getRow<VehicleRow>(s, 'vehicle', id);
/** 某車的紀錄，新到舊 */
export const recordsOf = (s: SyncState, vehicleId: string) =>
  liveRows<VehicleRecordRow>(s, 'vehicleRecord').filter((r) => r.vehicleId === vehicleId).sort((a, b) => b.date.localeCompare(a.date) || (b.odometer ?? 0) - (a.odometer ?? 0) || b.createdAt.localeCompare(a.createdAt));
