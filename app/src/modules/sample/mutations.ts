import { create, del, restore, uuid, type Mutation } from '../../data/mutationKit';
import { SAMPLE_NOTE_MAX } from './data';

/**
 * 範例模組的寫入：只寫自己宣告的資料表（sampleNote）。
 * 驗證在這裡做（沒有伺服器可擋），失敗回傳中文訊息；刪除一律軟刪除，畫面提供「復原」。
 */
export const sampleMutations = {
  addSampleNote(text: string, nowIso: string = new Date().toISOString()): Mutation | string {
    const v = text.trim();
    if (!v) return '請輸入內容';
    if (v.length > SAMPLE_NOTE_MAX) return `內容最多 ${SAMPLE_NOTE_MAX} 字`;
    const id = uuid();
    return { label: `新增「${v}」`, ops: [create('sampleNote', id, { text: v, createdAt: nowIso })], ids: { id } };
  },
  deleteSampleNote(id: string): Mutation {
    return { label: '刪除筆記', ops: [del('sampleNote', id)] };
  },
  restoreSampleNote(id: string): Mutation {
    return { label: '復原筆記', ops: [restore('sampleNote', id)] };
  },
};
