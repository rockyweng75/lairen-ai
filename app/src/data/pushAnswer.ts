/** 推播內直接回答（#80 用餐確認：吃／不吃）：推播 id 與按下的按鈕 */
export interface PushAnswer { id: string; action: 'eat' | 'skip' }
/** 用餐提醒的推播 id：`meal:<日期>:<餐>:<成員>`（截止後改變通知 `meal:chg:` 不帶按鈕） */
export const isMealAsk = (id: string) => id.startsWith('meal:') && !id.startsWith('meal:chg:');
