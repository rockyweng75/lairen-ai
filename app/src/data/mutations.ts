/**
 * 寫入一律產生變更紀錄（OpDraft）：畫面呼叫 `mutations.xxx`，回傳 Mutation 或錯誤訊息字串。
 * issue 250 起依模組拆開：核心在 data/coreMutations.ts、各模組在 modules/<key>/mutations.ts，
 * 這裡轉出 modules/mutations.ts 的彙整物件（呼叫端不用改）。共用零件在 data/mutationKit.ts。
 */
export { mutations } from '../modules/mutations';
export type { Mutation } from './mutationKit';
