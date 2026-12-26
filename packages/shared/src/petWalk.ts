/**
 * issue 284 背景散步：從寵物頁開始，手機可以關螢幕；回家時算出這趟的步數、距離、分鐘。
 * - 計步來源：手機內建計步器（開機後的累計值，開始／結束各讀一次相減）＋ Health Connect（有授權時，讀這段時間全部來源的彙總）
 * - 散步狀態只存在裝置；紀錄（PetWalk）只有步數、分鐘、公尺，不含位置
 * 純函式，App 讀感測器後丟進來算。
 */
import { PET_WALK_MAX_STEPS } from './pet';

/** 沒有 Health Connect 距離時，步數×步幅估算（公尺） */
export const PET_WALK_STRIDE_M = 0.7;
export const PET_WALK_MAX_METERS = 100000;
/** 連續這麼久步數沒增加就自動結束（記到最後有步數的時間） */
export const PET_WALK_IDLE_MS = 60 * 60_000;
/** 一趟最長（與 PetWalk.Minutes 上限 600 一致） */
export const PET_WALK_MAX_MS = 600 * 60_000;
/** 不到 1 分鐘不記 */
export const PET_WALK_MIN_MS = 60_000;
/** 判斷重開機：兩次讀到的開機時間差超過這個值 */
const BOOT_SLACK_MS = 2 * 60_000;

/** 計步器讀數：count＝開機後的累計步數，bootAt＝這次開機的時間（epoch 毫秒） */
export interface PetStepReading { count: number; bootAt: number }

/** 進行中的散步（只存在裝置） */
export interface PetWalkSession {
  /** 開始時間（epoch 毫秒） */
  start: number;
  /** 計步器：目前這次開機的起算值（重開機後歸零）；null＝讀不到計步器 */
  base: number | null;
  bootAt: number | null;
  /** 重開機之前已經算到的步數 */
  carried: number;
  /** 最後一次讀到的累計值與時間、最後一次步數增加的時間 */
  lastCount: number | null;
  lastAt: number;
  lastStepAt: number;
  /** 散步途中重開機過（重開機前最後一次讀數之後的步數算不到） */
  rebooted: boolean;
  /** 這趟在帶寵物出門（AR）撿了幾次球（日記卡用） */
  balls: number;
}

export function petWalkStart(now: number, r: PetStepReading | null): PetWalkSession {
  return { start: now, base: r?.count ?? null, bootAt: r?.bootAt ?? null, carried: 0, lastCount: r?.count ?? null, lastAt: now, lastStepAt: now, rebooted: false, balls: 0 };
}

/** 計步器目前算到的步數 */
export function petWalkCounted(s: PetWalkSession): number {
  if (s.base == null || s.lastCount == null) return s.carried;
  return s.carried + Math.max(0, s.lastCount - s.base);
}

/** 讀到一次計步器（打開 App、回到寵物頁、結束時）：偵測重開機、記下最後有步數的時間 */
export function petWalkSample(s: PetWalkSession, r: PetStepReading | null, now: number): PetWalkSession {
  if (!r || !Number.isFinite(r.count) || r.count < 0) return { ...s, lastAt: now };
  if (s.base == null || s.bootAt == null || s.lastCount == null) {
    // 開始時讀不到計步器：從現在開始算
    return { ...s, base: r.count, bootAt: r.bootAt, lastCount: r.count, lastAt: now };
  }
  const rebooted = Math.abs(r.bootAt - s.bootAt) > BOOT_SLACK_MS || r.count < s.lastCount;
  if (rebooted) {
    // 重開機：重開機前算到的先存起來，之後從 0 起算（中間沒讀到的步數會少算）
    return { ...s, carried: petWalkCounted(s), base: 0, bootAt: r.bootAt, lastCount: r.count, lastAt: now, lastStepAt: r.count > 0 ? now : s.lastStepAt, rebooted: true };
  }
  const moved = r.count > s.lastCount;
  return { ...s, lastCount: r.count, lastAt: now, lastStepAt: moved ? now : s.lastStepAt };
}

/**
 * 該不該自動結束：回傳結束時間（epoch 毫秒），不用結束回傳 null。
 * lastStep＝最後有步數的時間（Health Connect 有分段資料時比較準；沒有就用讀計步器時記下的）
 */
export function petWalkAutoEnd(s: PetWalkSession, now: number, lastStep?: number | null): number | null {
  const last = Math.max(s.lastStepAt, lastStep ?? 0, s.start);
  if (now - s.start >= PET_WALK_MAX_MS) return Math.min(s.start + PET_WALK_MAX_MS, Math.max(last, s.start));
  // 步數一直沒增加：要確定這段時間真的沒走（讀數晚於最後有步數 1 小時以上，或 Health Connect 說最後有步數是 1 小時前）
  const knownIdle = lastStep != null ? now - last >= PET_WALK_IDLE_MS : s.lastAt - last >= PET_WALK_IDLE_MS;
  return knownIdle ? last : null;
}

/** Health Connect 讀到的彙總（沒有授權或讀不到時整個是 null；個別欄位讀不到是 null） */
export interface PetWalkHealth { steps: number | null; meters: number | null }

export interface PetWalkResult {
  steps: number;
  minutes: number;
  meters: number;
  /** 距離是用步數估算的（畫面標「約」） */
  estimated: boolean;
  /** 重開機又沒有 Health Connect：步數不完整 */
  partial: boolean;
}

/**
 * 結束時算這趟的結果：
 * - 步數：Health Connect 與計步器取較大的（Health Connect 的資料可能晚幾分鐘才寫入）；重開機時以 Health Connect 為準，沒有就只算得到的部分並標不完整
 * - 距離：Health Connect 有距離就用，沒有用步數×0.7 公尺
 */
export function petWalkResult(s: PetWalkSession, end: number, hc: PetWalkHealth | null): PetWalkResult {
  const counted = petWalkCounted(s);
  const hcSteps = hc?.steps != null && Number.isFinite(hc.steps) && hc.steps >= 0 ? Math.round(hc.steps) : null;
  const raw = hcSteps == null ? counted : Math.max(hcSteps, counted);
  const steps = Math.min(PET_WALK_MAX_STEPS, Math.max(0, Math.round(raw)));
  const hcMeters = hc?.meters != null && Number.isFinite(hc.meters) && hc.meters > 0 ? hc.meters : null;
  const meters = Math.min(PET_WALK_MAX_METERS, Math.round(hcMeters ?? steps * PET_WALK_STRIDE_M));
  const minutes = Math.min(600, Math.max(0, Math.round((end - s.start) / 60_000)));
  return { steps, minutes, meters, estimated: hcMeters == null, partial: s.rebooted && hcSteps == null };
}

/** 散步中的通知與畫面：已走幾分鐘 */
export const petWalkMinutes = (s: Pick<PetWalkSession, 'start'>, now: number) => Math.max(0, Math.floor((now - s.start) / 60_000));

/** 距離顯示：1 公里以上用公里（一位小數），估算的前面加「約」 */
export function petWalkDistance(meters: number, estimated = false): string {
  if (!meters) return '';
  const v = meters >= 1000 ? `${(meters / 1000).toFixed(1).replace(/\.0$/, '')} 公里` : `${Math.round(meters)} 公尺`;
  return estimated ? `約 ${v}` : v;
}
