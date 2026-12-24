import type { OpDraft } from '@home/shared';
import { getRow, liveRows } from '../../data/sync';
import type { AppModule } from '../types';
import { forgetCalendarSync } from './calendarSync';
import { itemsInRange } from './data';
import { MEAL_SETTINGS_ID } from './meals';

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
  /**
   * 成員被移出：行程與待辦的負責人拿掉他（只指派給他的改成全家，不然沒有人看得到）；
   * 掌廚名單拿掉他（不然掌廚提醒只會送給已移出的人）
   */
  onMemberRemoved: (s, memberId) => {
    const ops: OpDraft[] = [];
    for (const e of liveRows<{ id: string; assignees?: string[] }>(s, 'planEvent')) {
      if (Array.isArray(e.assignees) && e.assignees.includes(memberId)) ops.push({ entity: 'planEvent', entityId: e.id, kind: 'patch', fields: { assignees: e.assignees.filter((a) => a !== memberId) } });
    }
    const meal = getRow<{ cooks?: string[]; isDeleted?: boolean }>(s, 'mealSettings', MEAL_SETTINGS_ID);
    if (meal && !meal.isDeleted && Array.isArray(meal.cooks) && meal.cooks.includes(memberId)) ops.push({ entity: 'mealSettings', entityId: MEAL_SETTINGS_ID, kind: 'patch', fields: { cooks: meal.cooks.filter((c) => c !== memberId) } });
    return ops;
  },
  // #80 ④ 離開家庭時刪掉寫入手機月曆的行程
  onLeaveHousehold: async (hid) => { await forgetCalendarSync(hid); },
  assistHelp: '加行程、待辦、紀念日、出席調查、用餐確認、存錢目標（「週六 10 點打疫苗」「媽媽生日 5/20」「週六聚餐誰能來」「存 500 到旅遊基金」）',
};
