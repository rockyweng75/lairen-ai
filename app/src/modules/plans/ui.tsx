import type { ModuleUi } from '../types';
import { CalendarSyncer } from './components/CalendarSyncer';

/** 家庭計劃的畫面擴充點：手機月曆同步（背景，#80） */
export const plansUi: ModuleUi = {
  key: 'plans',
  Background: CalendarSyncer,
};
