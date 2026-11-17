import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { widgetTaskHandler } from './taskHandler';

/** 在 App 進入點登記小工具背景工作（新增、定期更新、點擊） */
registerWidgetTaskHandler(widgetTaskHandler);
