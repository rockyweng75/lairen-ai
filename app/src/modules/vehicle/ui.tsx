import type { ModuleUi } from '../types';
import { VehicleLapseCards } from './components/VehicleLapseCards';
import { VehicleMigrator } from './components/VehicleMigrator';

/** 強制險過期警示放在首頁最上方（issue 165-B） */
function VehicleHomeAlert() {
  return <VehicleLapseCards aboveNav />;
}

/** 車輛管理的畫面擴充點：首頁置頂警示、舊資料遷移（背景） */
export const vehicleUi: ModuleUi = {
  key: 'vehicle',
  HomeAlert: VehicleHomeAlert,
  Background: VehicleMigrator,
};
