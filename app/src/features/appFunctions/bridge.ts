/**
 * issue 111：手機 AI（Android AppFunctions）原生殼的橋接。
 *
 * 原生殼（Android 16 以上、建置旗標打開時）只做三件事，不碰資料庫與金鑰：
 * - 讀 App 寫好的快照回答唯讀函式（回答邏輯與 @home/shared answerAppFn 對齊）
 * - 寫入函式只追加到收件匣（JSON 行），打開 App 後由 drainAppFnInbox 重新驗證
 * - 每次呼叫追加一行存取紀錄（函式名、時間、呼叫者套件、結果）
 * 這個版本還沒有接上原生註冊（需要實機開發與驗證），supported＝false 時設定照存、不寫快照。
 */
export interface AppFnBridge {
  supported: boolean;
  writeSnapshot(json: string): Promise<void>;
  takeInbox(): Promise<string>;
  takeLog(): Promise<string>;
}

export const appFnBridge: AppFnBridge = {
  supported: false,
  writeSnapshot: async () => {},
  takeInbox: async () => '',
  takeLog: async () => '',
};
