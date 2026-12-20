import type { ModuleUi } from '../types';
import { SampleTodayCard } from './components/SampleTodayCard';

/** 範例模組的畫面擴充點（首頁卡片；其他擴充點見 modules/types.ts 的 ModuleUi） */
export const sampleUi: ModuleUi = {
  key: 'sample',
  HomeCard: SampleTodayCard,
};
