import type { AppModule } from '../types';

/** 生活資訊：模組定義（issue 250 從 modules/builtin.ts 搬來）。名稱、資料表、依賴在 @home/shared 的 MODULE_REGISTRY */
export const lifeModule: AppModule = {
  key: 'life',
  route: '/life',
  areas: ['life'],
  accent: 'life',
  sections: [{ key: 'index', label: '今天', href: '/life' }, { key: 'settings', label: '設定', href: '/life/settings' }],
  // #64 分類頁（例：沒開的車班）仍顯示分類列，只是不選取任何一項
  sectionChips: { customizeHref: '/life?customize=' },
  sectionPages: ['/life/transit', '/life/oil', '/life/invoice', '/life/suspension', '/life/almanac'],
  summary: () => '天氣・車班・油價',
  assistHelp: '問天氣、油價、停班停課、發票（「明天會下雨嗎」）',
  // #46 生活資訊推播（降雨、節日…）：同一天同一種只送一次，紀錄保留 70 天
  pushPrefixes: [{ prefix: 'life.', keepMs: 70 * 86400000 }],
};
