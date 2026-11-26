import { entitlementCovers, LIFE_SOURCES, LIFE_UNSUPPORTED, PAID_PLATFORMS, type AccessMode, type Entitlement, type LifeKeys, type LifeSourceId, type PaidPlatform } from '@home/shared';

/** 狀態標籤的色調（對應 Badge tone） */
export type SourceTone = 'ok' | 'warning' | 'neutral' | 'pending';

/**
 * 生活資訊設定頁的「資料來源」清單：每個開放資料來源一列，合併狀態、今天用量、授權與金鑰設定。
 * 純函式（方便測試）：輸入裝置上的金鑰、解鎖、用量與暫停狀態，輸出畫面要顯示的列。
 */
/** free：免費；cwa：免費但要授權碼（選用）；paid：平台會收費（自己的金鑰或訂閱）；unsupported：暫停 */
export type SourceKind = 'free' | 'cwa' | 'paid' | 'unsupported';

export interface SourceRow {
  /** 列的 id（TDX 合併時刻表與公車為一列） */
  id: string;
  name: string;
  provider: string;
  kind: SourceKind;
  /** 這列包含的來源（用量與授權明細） */
  sources: LifeSourceId[];
  /** 付費平台（kind 為 paid 時） */
  platform?: PaidPlatform;
  status: { label: string; tone: SourceTone };
  used: number;
  budget: number;
  paused: boolean;
  /** 暫停或尚未支援的原因 */
  note?: string;
}

const GROUPS: Array<{ id: string; kind: SourceKind; sources: LifeSourceId[]; platform?: PaidPlatform }> = [
  { id: 'openMeteo', kind: 'paid', platform: 'openMeteo', sources: ['weather', 'airQuality'] },
  { id: 'cwaAlert', kind: 'cwa', sources: ['cwaAlert'] },
  { id: 'tdx', kind: 'paid', platform: 'tdx', sources: ['tdxTimetable', 'tdxBus'] },
  { id: 'oil', kind: 'free', sources: ['oil', 'oilHistory'] },
  { id: 'invoice', kind: 'free', sources: ['invoice'] },
  { id: 'calendar', kind: 'free', sources: ['calendar'] },
  { id: 'suspension', kind: 'free', sources: ['suspension'] },
  { id: 'recall', kind: 'unsupported', sources: ['recall'] },
];

export interface SourceInput {
  keys: LifeKeys;
  /** 各付費平台的使用方式 */
  modes: Partial<Record<PaidPlatform, AccessMode>>;
  entitlement: Entitlement | null;
  subscriptionReady: boolean;
  usage: Partial<Record<LifeSourceId, number>>;
  paused: Partial<Record<LifeSourceId, number>>;
  today: string;
  /** #93 用到家人分享金鑰的服務 */
  sharedBy?: Partial<Record<'tdx' | 'cwa' | 'openMeteo', string>>;
}

/** 這支手機有沒有填該平台的金鑰 */
export const hasPlatformKey = (keys: LifeKeys, p: PaidPlatform): boolean => (p === 'tdx' ? !!keys.tdx : p === 'openMeteo' ? !!keys.openMeteo : false);

/** 付費平台共同的狀態：自己的金鑰（有沒有填）或訂閱（解鎖、到期、平台是否開通） */
function paidStatus(i: SourceInput, p: PaidPlatform): SourceRow['status'] {
  const mode = i.modes[p] ?? (PAID_PLATFORMS[p].freeTier ? 'free' : 'byok');
  if (mode === 'free') return { label: '免費方案', tone: 'ok' };
  if (mode === 'byok') return hasPlatformKey(i.keys, p) ? { label: i.sharedBy?.[p] ? '家人分享的金鑰' : '自己的金鑰', tone: 'ok' } : { label: '需要金鑰', tone: 'warning' };
  if (!entitlementCovers(i.entitlement, i.today, p)) {
    const expired = !!i.entitlement?.exp && i.entitlement.exp < i.today && (i.entitlement.platforms[p]?.length ?? 0) > 0;
    return { label: expired ? '訂閱已過期' : '尚未訂閱', tone: 'warning' };
  }
  return i.subscriptionReady ? { label: '已訂閱', tone: 'ok' } : { label: '平台尚未開通', tone: 'pending' };
}

export function sourceRows(i: SourceInput): SourceRow[] {
  return GROUPS.map((g) => {
    const first = LIFE_SOURCES[g.sources[0]];
    const used = g.sources.reduce((n, s) => n + (i.usage[s] ?? 0), 0);
    const budget = g.sources.reduce((n, s) => n + LIFE_SOURCES[s].dailyBudget, 0);
    const paused = g.sources.some((s) => !!i.paused[s]);
    const unsupported = LIFE_UNSUPPORTED.find((u) => u.name === first.name);
    let status: SourceRow['status'];
    if (g.kind === 'unsupported') status = { label: '暫停', tone: 'neutral' };
    else if (paused) status = { label: '暫停中', tone: 'warning' };
    else if (g.kind === 'cwa') status = i.keys.cwa ? { label: i.sharedBy?.cwa ? '家人分享的授權碼' : '已設定授權碼', tone: 'ok' } : { label: '選用', tone: 'neutral' };
    else if (g.kind === 'paid') status = paidStatus(i, g.platform!);
    else status = { label: '免費', tone: 'ok' };
    const paid = g.platform ? PAID_PLATFORMS[g.platform] : null;
    return {
      id: g.id, name: paid?.name ?? (g.kind === 'cwa' ? '天氣特報' : first.name), provider: paid?.provider ?? first.provider, kind: g.kind, sources: g.sources,
      ...(g.platform ? { platform: g.platform } : {}), status, used, budget, paused,
      ...(unsupported ? { note: unsupported.reason } : paused ? { note: '連續失敗，暫停 15 分鐘後自動再試' } : {}),
    };
  });
}
