// 測試環境沒有 SafeAreaProvider：用套件內建的 mock（insets 全為 0）
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
