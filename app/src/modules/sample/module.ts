import type { AppModule } from '../types';
import { sampleNotes } from './data';

/** 範例模組：模組定義（App 端擴充點見 modules/types.ts；名稱與資料表在 @home/shared 的 MODULE_REGISTRY） */
export const sampleModule: AppModule = {
  key: 'sample',
  route: '/sample',
  // 路由第一段屬於這個模組：模組停用時不能進、上鎖時要驗證
  areas: ['sample'],
  accent: 'inventory',
  summary: (s) => {
    const n = sampleNotes(s).length;
    return n ? `${n} 則筆記` : '還沒有筆記';
  },
  // 助手說明 assistHelp 只寫已經有意圖支援的說法（意圖目前在 @home/shared ai/intentCatalog）
};
