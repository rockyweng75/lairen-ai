import { classifyScan } from '@home/shared';
import { scanCodes as defaultScanCodes } from '../../data/deviceOcr';

/**
 * 從相簿選的圖讀電子發票 QR（#79）：expo-camera scanFromURLAsync（經 deviceOcr.scanCodes）讀出所有代碼後分類。
 * - invoice：有左側 QR（右側 QR 一併帶入）→ 掃描頁既有的 parseInvoiceLeft 確認流程
 * - barcode：沒有發票但有商品條碼 → 照掃描處理
 * - none：讀不到 → 提示改用收據辨識（助手的分層：手機文字辨識 → 線上模型，結果需確認）
 * 只有右側 QR 而沒有左側也算 none（右側沒有發票號碼與金額）。
 */
export type ImageScanResult =
  | { kind: 'invoice'; left: string; rights: string[] }
  | { kind: 'barcode'; code: string }
  | { kind: 'none'; rightOnly: boolean };

export async function readInvoiceFromImage(uri: string, scan: (uri: string) => Promise<Array<{ type: string; data: string }>> = defaultScanCodes): Promise<ImageScanResult> {
  const codes = await scan(uri).catch(() => []);
  const kinds = codes.map((c) => ({ data: c.data, kind: classifyScan(c.data) }));
  const left = kinds.find((c) => c.kind === 'invoiceLeft');
  const rights = kinds.filter((c) => c.kind === 'invoiceRight').map((c) => c.data);
  if (left) return { kind: 'invoice', left: left.data, rights };
  const barcode = kinds.find((c) => c.kind === 'barcode');
  if (barcode) return { kind: 'barcode', code: barcode.data };
  return { kind: 'none', rightOnly: rights.length > 0 };
}
