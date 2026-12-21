import { del } from '../../data/mutationKit';
import { getRow } from '../../data/sync';
import type { AppModule } from '../types';
import { PET_WIDGET, petWidgetView } from './widget';

/** 電子寵物（issue 147）：模組定義。名稱與資料表在 @home/shared 的 MODULE_REGISTRY */
export const petModule: AppModule = {
  key: 'pet',
  route: '/pet',
  areas: ['pet', 'pet-ar'],
  accent: 'pet',
  summary: () => '一起做家事，寵物會長大',
  // issue 200 寵物推播（生病、病倒）：上鎖時遮蔽內容，已送出紀錄保留 3 天
  pushPrefixes: [{ prefix: 'pet:', keepMs: 3 * 86400000 }],
  // issue 147 成員移除時寵物一起軟刪除
  onMemberRemoved: (s, memberId) => (getRow(s, 'pet', memberId) ? [del('pet', memberId)] : []),
  assistHelp: '看寵物（「開寵物」）',
  widgets: [{ name: PET_WIDGET, data: (s, c) => petWidgetView(s, c.meId, c.nowIso, c.lockedModules) }],
};
