import { entitlementActive, LIFE_SOURCES, LIFE_UNSUPPORTED, type Entitlement, type LifeKeys, type LifeSourceId, type TdxMode } from '@home/shared';

/** 狀態標籤的色調（對應 Badge tone） */
export type SourceTone = 'ok' | 'warning' | 'neutral' | 'pending';

/**
 * 生活資訊設定頁的「資料來源」清單：每個開放資料來源一列，合併狀態、今天用量、授權與金鑰設定。
 * 純函式（方便測試）：輸入裝置上的金鑰、解鎖、用量與暫停狀態，輸出畫面要顯示的列。
 */
export type SourceKind = 'free' | 'cwa' | 'tdx' | 'unsupported';

export interface SourceRow {
  /** 列的 id（TDX 合併時刻表與公車為一列） */
  id: string;
  name: string;
  provider: string;
  kind: SourceKind;
  /** 這列包含的來源（用量與授權明細） */
  sources: LifeSourceId[];
  status: { label: string; tone: SourceTone };
  used: number;
  budget: number;
  paused: boolean;
  /** 暫停或尚未支援的原因 */
  note?: string;
}

const GROUPS: Array<{ id: string; kind: SourceKind; sources: LifeSourceId[]; name?: string; provider?: string }> = [
  { id: 'weather', kind: 'free', sources: ['weather'] },
  { id: 'airQuality', kind: 'free', sources: ['airQuality'] },
  { id: 'cwaAlert', kind: 'cwa', sources: ['cwaAlert'], name: '天氣特報' },
  { id: 'tdx', kind: 'tdx', sources: ['tdxTimetable', 'tdxBus'], name: 'TDX 車班', provider: '交通部 TDX 運輸資料流通服務' },
  { id: 'oil', kind: 'free', sources: ['oil'] },
  { id: 'invoice', kind: 'free', sources: ['invoice'] },
  { id: 'calendar', kind: 'free', sources: ['calendar'] },
  { id: 'suspension', kind: 'free', sources: ['suspension'] },
  { id: 'recall', kind: 'unsupported', sources: ['recall'] },
];

export interface SourceInput {
  keys: LifeKeys;
  tdxMode: TdxMode;
  entitlement: Entitlement | null;
  providerReady: boolean;
  usage: Partial<Record<LifeSourceId, number>>;
  paused: Partial<Record<LifeSourceId, number>>;
  today: string;
}

function tdxStatus(i: SourceInput): SourceRow['status'] {
  if (i.tdxMode === 'byok') return i.keys.tdx ? { label: '自己的金鑰', tone: 'ok' } : { label: '需要金鑰', tone: 'warning' };
  if (!entitlementActive(i.entitlement, i.today)) return { label: i.entitlement ? '解鎖已過期' : '尚未解鎖', tone: 'warning' };
  return i.providerReady ? { label: '供應商服務', tone: 'ok' } : { label: '服務尚未開通', tone: 'pending' };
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
    else if (g.kind === 'cwa') status = i.keys.cwa ? { label: '已設定授權碼', tone: 'ok' } : { label: '選用', tone: 'neutral' };
    else if (g.kind === 'tdx') status = tdxStatus(i);
    else status = { label: '免費', tone: 'ok' };
    return {
      id: g.id, name: g.name ?? first.name, provider: g.provider ?? first.provider, kind: g.kind, sources: g.sources, status, used, budget, paused,
      ...(unsupported ? { note: unsupported.reason } : paused ? { note: '連續失敗，暫停 15 分鐘後自動再試' } : {}),
    };
  });
}
