import type { ModuleUi } from '../types';
import { CircleSync } from './components/circles/CircleSync';

/** 居家倉管的畫面擴充點：親友圈同步（背景，#95） */
export const inventoryUi: ModuleUi = {
  key: 'inventory',
  Background: CircleSync,
};
