import { classifyScan, expiryFromText, looksLikeReceipt, parsePhotoJson, photoSystemPrompt, receiptTextSystemPrompt, type OnlineImage, type PhotoResult } from '@home/shared';
import { photoReply, type ChatMessage, type Engine, type OnlineModel } from './assistant';
import { itemViews } from '../modules/inventory/data';
import type { PhotoCache } from './photoCache';
import { findBarcode } from '../modules/inventory/scan';
import type { SyncState } from './sync';

/**
 * 助手照片分層辨識（能在手機上做的先做，不呼叫線上模型）：
 * 1. 讀 QR／條碼：電子發票 → 掃描頁的發票確認；商品條碼 → 比對已綁定的物品
 * 2. 手機上文字辨識（Android ML Kit）：抓到效期 → 補效期卡片
 * 3. 收據：只把辨識出的「文字」送線上模型整理成品項
 * 4. 以上都不行且線上模型已開啟 → 才送照片（縮小後）
 * 第 3、4 層呼叫線上模型前先以內容雜湊查快取（photoCache），同一張只辨識一次
 */
export type PhotoLayer = 'code' | 'ocr' | 'text' | 'photo' | 'cache';
export const LAYER_NOTE: Record<PhotoLayer, string> = {
  code: '讀取條碼，沒有傳送資料',
  ocr: '文字辨識，沒有傳送資料',
  text: '已傳送辨識出的文字，沒有傳送照片',
  photo: '已傳送照片（縮小到 768 寬）',
  cache: '使用先前的辨識結果，沒有傳送資料',
};

export interface PhotoDeps {
  /** 讀照片裡的 QR／條碼；不支援時回傳空陣列 */
  scanCodes: (uri: string) => Promise<Array<{ type: string; data: string }>>;
  /** 手機上文字辨識；網頁版或失敗回傳 null */
  recognizeText: (uri: string) => Promise<string | null>;
  online: OnlineModel | null;
  photoForModel: (uri: string) => Promise<OnlineImage>;
  /** 線上辨識結果快取（與 hash 一起提供才啟用） */
  cache?: PhotoCache;
  /** 內容雜湊（SHA-256） */
  hash?: (data: string) => Promise<string>;
}

export type PhotoOutcome =
  /** 電子發票 QR：交給掃描頁的發票確認 */
  | { kind: 'invoice'; codes: string[] }
  | { kind: 'reply'; layer: PhotoLayer; message: Omit<ChatMessage, 'id' | 'at' | 'role'> }
  /** 需要線上模型（提示開啟設定） */
  | { kind: 'needsOnline'; message: Omit<ChatMessage, 'id' | 'at' | 'role'> };

const reply = (layer: PhotoLayer, m: Omit<ChatMessage, 'id' | 'at' | 'role' | 'engine' | 'note'>, provider?: string): PhotoOutcome => ({
  kind: 'reply', layer, message: { ...m, engine: (layer === 'code' || layer === 'ocr' || layer === 'cache' ? 'device' : 'online') as Engine, note: LAYER_NOTE[layer], ...(provider && layer !== 'cache' ? { provider } : {}) },
});

export async function analyzePhoto(s: SyncState, uri: string, today: string, deps: PhotoDeps, providerName?: string): Promise<PhotoOutcome> {
  // 1. QR／條碼
  const codes = await deps.scanCodes(uri).catch(() => []);
  const left = codes.find((c) => classifyScan(c.data) === 'invoiceLeft');
  if (left) return { kind: 'invoice', codes: [left.data, ...codes.filter((c) => classifyScan(c.data) === 'invoiceRight').map((c) => c.data)] };
  const barcode = codes.find((c) => classifyScan(c.data) === 'barcode');
  const bound = barcode ? findBarcode(s, barcode.data) : undefined;
  const boundItem = bound ? itemViews(s).find((i) => i.id === bound.itemId) : undefined;

  // 2. 手機上文字辨識 → 效期
  const text = (await deps.recognizeText(uri).catch(() => null))?.trim() || null;
  const expiry = text ? expiryFromText(text, today) : null;
  if (expiry) {
    const r: PhotoResult = { kind: 'expiry', store: null, date: null, total: null, items: [], expiryDate: expiry, product: boundItem?.name ?? null };
    return reply('ocr', photoReply(s, r, today) as Omit<ChatMessage, 'id' | 'at' | 'role'>);
  }
  if (boundItem) {
    return reply('code', { text: `讀到條碼 ${barcode!.data}，是「${boundItem.name}」。要做什麼？`, quick: [`${boundItem.name}還剩多少`, `${boundItem.name}用完了`, `買了${boundItem.name}`] });
  }

  // 線上辨識前查快取：命中就不呼叫線上模型
  const cache = deps.cache && deps.hash ? { store: deps.cache, hash: deps.hash } : null;
  const keyOf = async (data: string) => (cache ? cache.hash(data).catch(() => null) : null);

  // 3. 收據：只送文字
  const receiptText = text && looksLikeReceipt(text);
  if (receiptText && deps.online) {
    const body = text!.slice(0, 4000);
    const key = await keyOf(body);
    const hit = key ? await cache!.store.get('text', key).catch(() => null) : null;
    if (hit) return reply('cache', photoReply(s, hit, today) as Omit<ChatMessage, 'id' | 'at' | 'role'>);
    try {
      const raw = await deps.online.call(deps.online.config, { system: receiptTextSystemPrompt(today), text: body, json: true, maxTokens: 1024 });
      const p = parsePhotoJson(raw);
      if (p.ok && p.result.kind === 'receipt') {
        if (key) await cache!.store.put('text', key, p.result).catch(() => {});
        return reply('text', photoReply(s, p.result, today) as Omit<ChatMessage, 'id' | 'at' | 'role'>, providerName);
      }
    } catch {
      // 文字整理失敗就改送照片
    }
  }

  // 4. 送照片（以縮圖後的內容查快取）
  if (deps.online) {
    const image = await deps.photoForModel(uri);
    const key = await keyOf(image.base64);
    const hit = key ? await cache!.store.get('photo', key).catch(() => null) : null;
    if (hit) return reply('cache', photoReply(s, hit, today) as Omit<ChatMessage, 'id' | 'at' | 'role'>);
    const raw = await deps.online.call(deps.online.config, { system: photoSystemPrompt(today), text: '請辨識這張照片。', image, json: true, maxTokens: 1024 });
    const p = parsePhotoJson(raw);
    if (!p.ok) return reply('photo', { text: `沒有辨識出來（${p.reason}）。換個角度或拍清楚一點再試試。` }, providerName);
    if (key) await cache!.store.put('photo', key, p.result).catch(() => {});
    return reply('photo', photoReply(s, p.result, today) as Omit<ChatMessage, 'id' | 'at' | 'role'>, providerName);
  }

  const hint = '開啟線上模型（助手設定，自備金鑰）後可以辨識更多照片。';
  if (barcode) return { kind: 'needsOnline', message: { text: `讀到條碼 ${barcode.data}，還沒有綁定物品。到「掃描」掃一次就能綁定；${hint}`, link: { label: '前往掃描', href: '/scan' }, engine: 'device', note: LAYER_NOTE.code } };
  if (receiptText) return { kind: 'needsOnline', message: { text: `看起來是一張收據。${hint}整理品項時只會傳送辨識出的文字，不傳照片。`, engine: 'device', note: LAYER_NOTE.ocr } };
  if (text) return { kind: 'needsOnline', message: { text: `讀到文字，但看不出效期日期或收據。拍近一點讓日期清楚，或${hint}`, engine: 'device', note: LAYER_NOTE.ocr } };
  return { kind: 'needsOnline', message: { text: `沒有讀到條碼或文字。${hint}` } };
}
