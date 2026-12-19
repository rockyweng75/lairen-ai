import { normalizeProductName } from '@home/shared';
import { getRow, type SyncState } from '../../data/sync';

/** 條碼綁定：家庭內唯一（id 由條碼決定，不同裝置同時綁定會合併） */
export interface BarcodeRow { id: string; barcode: string; itemId: string; unit: string; productName: string | null; isDeleted: boolean }
export interface InvoiceRow { id: string; number: string; date: string; sellerId: string; total: number; operationId: string; createdBy: string | null; createdAt: string; isDeleted: boolean }
/** 品名對應：賣方＋品名 → 物品、單位與每件數量 */
export interface AliasRow { id: string; sellerId: string; name: string; itemId: string; unit: string; perUnit: number; isDeleted: boolean }

export const barcodeId = (code: string) => `bc:${code.trim()}`;
export const invoiceId = (number: string) => `inv:${number.trim().toUpperCase()}`;
export const aliasId = (sellerId: string, name: string) => `alias:${sellerId}:${normalizeProductName(name)}`;

export const findBarcode = (s: SyncState, code: string) => getRow<BarcodeRow>(s, 'itemBarcode', barcodeId(code));
export const findInvoice = (s: SyncState, number: string) => getRow<InvoiceRow>(s, 'invoice', invoiceId(number));
export const findAlias = (s: SyncState, sellerId: string, name: string) => getRow<AliasRow>(s, 'productAlias', aliasId(sellerId, name));
