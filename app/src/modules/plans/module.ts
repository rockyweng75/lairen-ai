import type { AppModule } from '../types';
import { forgetCalendarSync } from './calendarSync';
import { itemsInRange } from './data';

/** 家庭計劃：模組定義（issue 250 從 modules/builtin.ts 搬來）。名稱、資料表、依賴在 @home/shared 的 MODULE_REGISTRY */
export const plansModule: AppModule = {
  key: 'plans',
  route: '/plans',
  // #80 家庭計劃的出席調查、紀念日、手機月曆：家庭計劃上鎖或停用時一起擋
  areas: ['plans', 'polls', 'anniversaries', 'calendar-sync'],
  accent: 'plans',
  sections: [{ key: 'index', label: '月曆', href: '/plans' }, { key: 'todos', label: '待辦', href: '/plans/todos' }, { key: 'meals', label: '吃飯', href: '/plans/meals' }, { key: 'goals', label: '目標', href: '/plans/goals' }],
  summary: (s, today) => {
    const n = itemsInRange(s, today, today, null).filter((x) => !x.done).length;
    return n ? `今天 ${n} 件` : '今天沒有安排';
  },
  // #80 ④ 離開家庭時刪掉寫入手機月曆的行程
  onLeaveHousehold: async (hid) => { await forgetCalendarSync(hid); },
  assistHelp: '加行程、待辦、用餐確認、存錢目標（「週六 10 點打疫苗」「提醒我倒垃圾」「存 500 到旅遊基金」）',
};
