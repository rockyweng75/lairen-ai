import type { LifeTip } from './rules';

/**
 * 生活資訊「今天」頁的卡片：使用者自訂要顯示哪些、順序，以及「和你家有關」要哪些提醒。
 * 只影響畫面顯示；查詢仍依「資料來源」設定（推播與桌面小工具也用同一份資料）。
 * 設定存在這台裝置（LifeSettings.cards／hiddenTips），不同步。
 */
export type LifeCardId = 'suspension' | 'weather' | 'hourly' | 'air' | 'almanac' | 'tips' | 'rail' | 'invoice' | 'recall' | 'oil' | 'week';

export interface LifeCardMeta { id: LifeCardId; label: string; desc: string; /** 預設是否顯示 */ on: boolean; /** 附在另一張卡片裡（只能開關，跟著該卡片排序） */ partOf?: LifeCardId }

/** 預設順序 */
export const LIFE_CARDS: readonly LifeCardMeta[] = [
  { id: 'suspension', label: '停班停課', desc: '人事總處有公告時才出現', on: true },
  { id: 'weather', label: '目前天氣', desc: '溫度、今天高低溫、降雨機率、濕度', on: true },
  { id: 'hourly', label: '逐 3 小時', desc: '附在目前天氣下方', on: true, partOf: 'weather' },
  { id: 'air', label: '空氣品質', desc: '附在目前天氣裡（模型推估）', on: true, partOf: 'weather' },
  { id: 'almanac', label: '節氣與農民曆', desc: '農曆、節氣、節日倒數（宜忌可在設定關閉）', on: true },
  { id: 'tips', label: '和你家有關', desc: '降雨撞行程、曬棉被、除濕、連假等提醒', on: true },
  { id: 'rail', label: '常用車班', desc: '每條常用路線的下一班車', on: false },
  { id: 'invoice', label: '發票對獎', desc: '開獎後顯示中獎結果', on: true },
  { id: 'recall', label: '回收警示', desc: '家裡物品可能在食藥署回收名單時出現', on: true },
  { id: 'oil', label: '油價', desc: '本週／下週牌價與漲跌', on: true },
  { id: 'week', label: '未來一週', desc: '每天的天氣、溫度與降雨機率', on: true },
];
const META = new Map(LIFE_CARDS.map((c) => [c.id, c]));

export interface LifeCardPref { id: LifeCardId; on: boolean }

/** 「和你家有關」的提醒分組（冷熱、空品各合成一組） */
export const LIFE_TIP_GROUPS: ReadonlyArray<{ id: string; label: string; kinds: LifeTip['kind'][] }> = [
  { id: 'rain', label: '降雨撞行程', kinds: ['rain'] },
  { id: 'storm', label: '大雨強風', kinds: ['storm'] },
  { id: 'quilt', label: '曬棉被', kinds: ['quilt'] },
  { id: 'humid', label: '潮濕除濕', kinds: ['humid'] },
  { id: 'temp', label: '冷氣暖氣保養', kinds: ['cold', 'hot'] },
  { id: 'air', label: '空品與口罩', kinds: ['air', 'mask'] },
  { id: 'oilUp', label: '油價調漲', kinds: ['oilUp'] },
  { id: 'holiday', label: '連假', kinds: ['holiday'] },
  { id: 'uv', label: '紫外線防曬', kinds: ['uv'] },
  { id: 'sunset', label: '日落收衣服', kinds: ['sunset'] },
  { id: 'festival', label: '節日採購', kinds: ['festival'] },
];

/**
 * 整理成完整清單：依使用者順序，丟掉不認得的、補上新版才有的卡片（放在預設位置附近），
 * 附屬卡片（逐 3 小時、空品）緊跟在所屬卡片後面。
 */
export function lifeCards(prefs: readonly LifeCardPref[] | undefined | null): LifeCardPref[] {
  const seen = new Set<LifeCardId>();
  const out: LifeCardPref[] = [];
  for (const p of prefs ?? []) {
    if (!META.has(p.id) || seen.has(p.id) || META.get(p.id)!.partOf) continue;
    seen.add(p.id);
    out.push({ id: p.id, on: !!p.on });
  }
  // 新卡片：插在預設順序中前一張卡片的後面
  LIFE_CARDS.forEach((c, i) => {
    if (c.partOf || seen.has(c.id)) return;
    seen.add(c.id);
    const prev = LIFE_CARDS.slice(0, i).reverse().find((x) => !x.partOf && seen.has(x.id) && x.id !== c.id);
    const at = prev ? out.findIndex((x) => x.id === prev.id) + 1 : 0;
    out.splice(at, 0, { id: c.id, on: c.on });
  });
  // 附屬卡片的開關
  const result: LifeCardPref[] = [];
  for (const p of out) {
    result.push(p);
    for (const c of LIFE_CARDS) {
      if (c.partOf !== p.id) continue;
      const saved = prefs?.find((x) => x.id === c.id);
      result.push({ id: c.id, on: saved ? !!saved.on : c.on });
    }
  }
  return result;
}

/** 卡片要不要顯示（附屬卡片：所屬卡片關掉時也不顯示） */
export function lifeCardOn(cards: readonly LifeCardPref[], id: LifeCardId): boolean {
  const p = cards.find((c) => c.id === id);
  if (!p?.on) return false;
  const parent = META.get(id)?.partOf;
  return parent ? lifeCardOn(cards, parent) : true;
}

export function toggleLifeCard(cards: readonly LifeCardPref[], id: LifeCardId, on: boolean): LifeCardPref[] {
  return lifeCards(cards).map((c) => (c.id === id ? { ...c, on } : c));
}

/** 上移／下移一張主卡片（附屬卡片跟著走） */
export function moveLifeCard(cards: readonly LifeCardPref[], id: LifeCardId, dir: -1 | 1): LifeCardPref[] {
  const all = lifeCards(cards);
  const main = all.filter((c) => !META.get(c.id)!.partOf);
  const i = main.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= main.length) return all;
  [main[i], main[j]] = [main[j], main[i]];
  return lifeCards([...main, ...all.filter((c) => META.get(c.id)!.partOf)]);
}

/** 主卡片依順序（今天頁照這個排） */
export const mainLifeCards = (cards: readonly LifeCardPref[]): LifeCardId[] => cards.filter((c) => !META.get(c.id)?.partOf).map((c) => c.id);

/** 依使用者關掉的提醒分組篩選 */
export function filterTips(tips: LifeTip[], hiddenGroups: readonly string[] | undefined | null): LifeTip[] {
  if (!hiddenGroups?.length) return tips;
  const hidden = new Set(LIFE_TIP_GROUPS.filter((g) => hiddenGroups.includes(g.id)).flatMap((g) => g.kinds));
  return tips.filter((t) => !hidden.has(t.kind));
}
