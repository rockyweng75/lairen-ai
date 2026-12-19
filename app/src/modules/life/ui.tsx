import type { ModuleUi } from '../types';
import { markLifeReady } from './refresh';
import { useLifeSections } from './sections';

/** 生活資訊的畫面擴充點：App 就緒後才允許請求（#87）、依開啟的分類顯示頁首分類列（#64） */
export const lifeUi: ModuleUi = {
  key: 'life',
  onAppReady: markLifeReady,
  useSections: useLifeSections,
};
