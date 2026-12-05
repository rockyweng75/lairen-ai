/**
 * 電子寵物（#147）：狀態推算、經驗值與等級、部位選項與解鎖、資料驗證。
 * 全部是純函式；狀態、經驗值、等級都不存，一律由家裡現有的資料推算（避免同步衝突）。
 * 只存 Pet（id＝成員 id）：名字、部位、背景（docs/data-model.md §12）。
 */
import { addDays } from './stock';

// ── 部位與背景選項 ─────────────────────────────────

/** [值, 名稱, 解鎖等級] */
export type PetOption = readonly [string, string, number];

export const PET_HABITS = [
  ['cat', '貓', 1], ['dog', '狗', 1], ['rabbit', '兔', 1], ['hamster', '倉鼠', 1], ['bird', '鳥', 1],
  ['twbear', '台灣黑熊', 1], ['leopardcat', '石虎', 1], ['pangolin', '穿山甲', 1], ['magpie', '台灣藍鵲', 1], ['macaque', '台灣獼猴', 1], ['deer', '梅花鹿', 1],
] as const satisfies readonly PetOption[];

export const PET_PART_OPTIONS = {
  habit: PET_HABITS,
  body: [['round', '圓糰', 1], ['drop', '水滴', 1], ['square', '方糰', 1]],
  fur: [['tuft', '呆毛', 1], ['fluffy', '蓬鬆', 1], ['smooth', '光滑', 1]],
  ears: [['cat', '貓耳', 1], ['bunny', '兔耳', 1], ['bear', '熊耳', 1], ['none', '沒有', 1]],
  extra: [['none', '沒有', 1], ['wings', '小翅膀', 3], ['antenna', '觸角', 5], ['horns', '小角', 6], ['antlers', '鹿角', 1]],
  eyes: [['round', '圓眼', 1], ['bean', '豆豆眼', 1], ['sparkle', '亮晶晶', 1]],
  mouth: [['cat', '貓嘴＋鬍鬚', 1], ['smile', '微笑', 1], ['beak', '小嘴喙', 1]],
  tail: [['curl', '捲尾', 1], ['long', '長尾', 1], ['puff', '毛球', 1], ['none', '沒有', 1]],
  pattern: [['belly', '白肚', 1], ['spots', '斑點', 1], ['stripes', '條紋', 1], ['vmark', '胸前白 V', 1], ['scales', '鱗片', 1], ['none', '沒有', 1]],
  acc: [['none', '沒有', 1], ['sprout', '小芽', 1], ['bow', '領結', 1], ['scarf', '圍巾', 2], ['hat', '派對帽', 3], ['flower', '小花', 5]],
} as const satisfies Record<string, readonly PetOption[]>;

export type PetPartKey = keyof typeof PET_PART_OPTIONS;
export const PET_PART_LABEL: Record<PetPartKey, string> = { habit: '習性', body: '身體', fur: '毛髮', ears: '耳朵', extra: '特徵', eyes: '眼睛', mouth: '嘴巴', tail: '尾巴', pattern: '花紋', acc: '配件' };
export type PetHabit = (typeof PET_HABITS)[number][0];
export type PetParts = { [K in PetPartKey]: (typeof PET_PART_OPTIONS)[K][number][0] } & { color: number };

/** 顏色的名稱（色碼在 design/tokens.json pet.palettes，順序相同） */
export const PET_COLOR_NAMES = ['薄荷', '奶茶', '粉桃', '天空', '灰灰', '檸檬', '葡萄', '墨黑', '藍鵲藍', '栗棕'] as const;

export const PET_SCENE_OPTIONS = {
  time: [['auto', '依現在時間', 1], ['day', '白天', 1], ['dusk', '黃昏', 1], ['night', '夜晚', 1]],
  season: [['spring', '春', 1], ['summer', '夏', 1], ['autumn', '秋', 1], ['winter', '冬', 1]],
  weather: [['sunny', '晴', 1], ['cloudy', '多雲', 1], ['rain', '下雨', 1], ['snow', '下雪', 1]],
  far: [['hill', '山丘', 1], ['city', '城市', 1], ['window', '窗邊', 1]],
  ground: [['grass', '草地', 1], ['wood', '木地板', 1], ['carpet', '地毯', 1]],
} as const satisfies Record<string, readonly PetOption[]>;
export type PetSceneKey = keyof typeof PET_SCENE_OPTIONS;
export const PET_SCENE_LABEL: Record<PetSceneKey, string> = { time: '時段', season: '季節', weather: '天氣', far: '遠景', ground: '地面' };

export const PET_PROPS = [['bed', '窩', 1], ['bowl', '碗', 1], ['ball', '球', 1], ['plant', '盆栽', 1], ['flowers', '花圃', 2], ['tree', '樹', 2], ['fence', '圍籬', 4], ['lamp', '路燈', 4]] as const satisfies readonly PetOption[];
export type PetProp = (typeof PET_PROPS)[number][0];

export type PetScene = { [K in PetSceneKey]: (typeof PET_SCENE_OPTIONS)[K][number][0] } & { props: PetProp[] };

export const DEFAULT_PET_PARTS: PetParts = { habit: 'cat', body: 'round', fur: 'tuft', ears: 'cat', extra: 'none', eyes: 'round', mouth: 'cat', tail: 'curl', pattern: 'belly', acc: 'sprout', color: 0 };
export const DEFAULT_PET_SCENE: PetScene = { time: 'auto', season: 'spring', weather: 'sunny', far: 'hill', ground: 'grass', props: ['bed', 'bowl', 'ball', 'plant'] };

/** 台灣原生動物的「套用外型」（套用後仍可再改） */
export const PET_PRESETS: Partial<Record<PetHabit, Partial<PetParts>>> = {
  twbear: { ears: 'bear', color: 7, pattern: 'vmark', extra: 'none', tail: 'puff', mouth: 'smile', eyes: 'round' },
  leopardcat: { ears: 'cat', color: 1, pattern: 'spots', extra: 'none', tail: 'long', mouth: 'cat', eyes: 'round' },
  pangolin: { ears: 'none', color: 9, pattern: 'scales', extra: 'none', tail: 'long', mouth: 'smile', eyes: 'bean' },
  magpie: { ears: 'none', color: 8, pattern: 'belly', extra: 'wings', tail: 'long', mouth: 'beak', eyes: 'sparkle' },
  macaque: { ears: 'bear', color: 4, pattern: 'belly', extra: 'none', tail: 'puff', mouth: 'smile', eyes: 'round' },
  deer: { ears: 'none', color: 9, pattern: 'spots', extra: 'antlers', tail: 'puff', mouth: 'smile', eyes: 'round' },
};

/** 套用預設外型：鎖住的選項（等級不夠）維持原本的選擇 */
export function applyPetPreset(parts: PetParts, level: number): PetParts {
  const preset = PET_PRESETS[parts.habit] ?? {};
  const out = { ...parts } as Record<string, unknown>;
  for (const [k, v] of Object.entries(preset)) {
    if (k === 'color' || isPetOptionUnlocked(k as PetPartKey, String(v), level)) out[k] = v;
  }
  return out as PetParts;
}

const optionOf = (list: readonly PetOption[], v: string) => list.find((o) => o[0] === v);
export const petOptionLevel = (key: PetPartKey, v: string): number | null => optionOf(PET_PART_OPTIONS[key], v)?.[2] ?? null;
export const isPetOptionUnlocked = (key: PetPartKey, v: string, level: number) => {
  const need = petOptionLevel(key, v);
  return need != null && level >= need;
};
export const isPetPropUnlocked = (p: string, level: number) => {
  const o = optionOf(PET_PROPS, p);
  return !!o && level >= o[2];
};

/** 驗證寵物資料；回傳錯誤訊息，沒問題時 null。level＝目前推算的等級（未解鎖的選項不能選） */
export function checkPet(input: { name: string; parts: PetParts; scene: PetScene }, level: number): string | null {
  const name = input.name.trim();
  if (!name) return '請幫寵物取名字';
  if ([...name].length > 12) return '名字最多 12 個字';
  for (const key of Object.keys(PET_PART_OPTIONS) as PetPartKey[]) {
    const v = (input.parts as Record<string, unknown>)[key];
    const need = typeof v === 'string' ? petOptionLevel(key, v) : null;
    if (need == null) return `${PET_PART_LABEL[key]}的選項不正確`;
    if (level < need) return `${PET_PART_LABEL[key]}「${optionOf(PET_PART_OPTIONS[key], v as string)![1]}」要 Lv.${need} 才能用`;
  }
  if (!Number.isInteger(input.parts.color) || input.parts.color < 0 || input.parts.color >= PET_COLOR_NAMES.length) return '顏色不正確';
  for (const key of Object.keys(PET_SCENE_OPTIONS) as PetSceneKey[]) {
    const v = (input.scene as Record<string, unknown>)[key];
    if (typeof v !== 'string' || !optionOf(PET_SCENE_OPTIONS[key], v)) return `${PET_SCENE_LABEL[key]}的選項不正確`;
  }
  if (!Array.isArray(input.scene.props)) return '擺設不正確';
  for (const p of input.scene.props) {
    const o = optionOf(PET_PROPS, p);
    if (!o) return '擺設不正確';
    if (level < o[2]) return `擺設「${o[1]}」要 Lv.${o[2]} 才能用`;
  }
  return null;
}

/** 把舊資料或缺欄位的資料補成完整的寵物（未知值用預設） */
export function normalizePet(parts: Partial<PetParts> | undefined, scene: Partial<PetScene> | undefined): { parts: PetParts; scene: PetScene } {
  const p = { ...DEFAULT_PET_PARTS } as Record<string, unknown>;
  for (const key of Object.keys(PET_PART_OPTIONS) as PetPartKey[]) {
    const v = (parts as Record<string, unknown> | undefined)?.[key];
    if (typeof v === 'string' && optionOf(PET_PART_OPTIONS[key], v)) p[key] = v;
  }
  const c = parts?.color;
  if (Number.isInteger(c) && (c as number) >= 0 && (c as number) < PET_COLOR_NAMES.length) p.color = c;
  const sc = { ...DEFAULT_PET_SCENE } as Record<string, unknown>;
  for (const key of Object.keys(PET_SCENE_OPTIONS) as PetSceneKey[]) {
    const v = (scene as Record<string, unknown> | undefined)?.[key];
    if (typeof v === 'string' && optionOf(PET_SCENE_OPTIONS[key], v)) sc[key] = v;
  }
  if (Array.isArray(scene?.props)) sc.props = scene!.props.filter((x) => optionOf(PET_PROPS, x));
  return { parts: p as PetParts, scene: sc as PetScene };
}

// ── 狀態推算 ──────────────────────────────────────

export const PET_NEUTRAL = 70;
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export interface PetStatusInput {
  /** 倉管：有設安全存量的消耗品數、其中低於安全存量的數量、已過期仍有庫存的批次數；倉管停用或上鎖時 null */
  inventory: { tracked: number; low: number; expired: number } | null;
  /** 家庭計劃：本週（週一起）到今天為止的行程與待辦數、已完成數；逾期待辦數、3 天內到期未完成的待辦數；停用或上鎖時 null */
  plans: { weekTotal: number; weekDone: number; overdue: number; dueSoon: number } | null;
}

export interface PetStatus {
  /** 0–100；模組停用或上鎖時 null（以中性值參與分級） */
  full: number | null;
  mood: number | null;
  clean: number | null;
  /** 0 無精打采、1 普通、2 精神飽滿 */
  grade: 0 | 1 | 2;
}

/**
 * 寵物狀態（全家共同）：
 * 飽足＝100 − 60×低存量比例 − 8×過期批次；心情＝本週完成率（沒有項目時 70）；乾淨＝100 − 15×逾期待辦 − 5×3 天內到期
 */
export function petStatus(input: PetStatusInput): PetStatus {
  const inv = input.inventory;
  const full = inv ? clamp(100 - 60 * (inv.tracked ? inv.low / inv.tracked : 0) - 8 * inv.expired) : null;
  const pl = input.plans;
  const mood = pl ? (pl.weekTotal ? clamp((pl.weekDone / pl.weekTotal) * 100) : PET_NEUTRAL) : null;
  const clean = pl ? clamp(100 - 15 * pl.overdue - 5 * pl.dueSoon) : null;
  return { full, mood, clean, grade: petGrade({ full, mood, clean }) };
}

export function petGrade(s: { full: number | null; mood: number | null; clean: number | null }): 0 | 1 | 2 {
  const avg = ((s.full ?? PET_NEUTRAL) + (s.mood ?? PET_NEUTRAL) + (s.clean ?? PET_NEUTRAL)) / 3;
  return avg >= 67 ? 2 : avg >= 34 ? 1 : 0;
}

/** 畫圖用：null 換成中性值 */
export const petLook = (s: PetStatus) => ({ full: s.full ?? PET_NEUTRAL, mood: s.mood ?? PET_NEUTRAL, clean: s.clean ?? PET_NEUTRAL });

// ── 經驗值與等級 ──────────────────────────────────

export type PetChoreKind = 'todo' | 'purchase' | 'stock' | 'care' | 'reply' | 'ledger';
export const PET_EXP: Record<PetChoreKind, number> = { todo: 20, purchase: 20, care: 15, stock: 10, reply: 5, ledger: 5 };
export const PET_EXP_LABEL: Record<PetChoreKind, string> = { todo: '完成待辦', purchase: '完成採購', care: '記保養', stock: '整理庫存', reply: '回覆家人', ledger: '記帳' };
export const PET_DAILY_CAP = 200;
export const PET_WEEK_BONUS = 50;

export interface PetChore {
  kind: PetChoreKind;
  /** 台北日期 YYYY-MM-DD */
  date: string;
  /** 參與者（協作：每位參與者都得全額） */
  members: string[];
  /** 防刷：同一個 key 同一天同一類只算一次（例：物品 id） */
  key: string;
}

export interface PetWeek {
  /** 週一 */
  start: string;
  total: number;
  done: number;
}

/** 某天所屬那週的週一（台北日期） */
export function weekStartOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((d + 6) % 7));
}

export interface PetExp {
  total: number;
  /** 連續天數（到今天或昨天為止，至少做 1 件家事的連續日數） */
  streak: number;
  /** 本週做了哪些家事（類別 → 件數） */
  week: Partial<Record<PetChoreKind, number>>;
  weekCount: number;
}

/**
 * 某成員的經驗值：每件家事依類別給分（協作的參與者都得全額）、同 key 同天同類只算一次、
 * 連續天數加成 min(連續, 7)×5%、每天上限 200；全家當週完成率 ≥ 80% 每人 +50（只算已結束的週與本週）。
 */
export function petExp(chores: readonly PetChore[], member: string, weeks: readonly PetWeek[], today: string): PetExp {
  const byDay = new Map<string, number>();
  const seen = new Set<string>();
  const thisWeek = weekStartOf(today);
  const week: Partial<Record<PetChoreKind, number>> = {};
  let weekCount = 0;
  for (const c of chores) {
    if (!c.members.includes(member) || c.date > today) continue;
    const k = `${c.date}|${c.kind}|${c.key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    byDay.set(c.date, (byDay.get(c.date) ?? 0) + PET_EXP[c.kind]);
    if (c.date >= thisWeek) { week[c.kind] = (week[c.kind] ?? 0) + 1; weekCount++; }
  }
  let total = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of [...byDay.keys()].sort()) {
    run = prev && addDays(prev, 1) === day ? run + 1 : 1;
    prev = day;
    const base = byDay.get(day)!;
    total += Math.min(PET_DAILY_CAP, Math.round(base * (1 + Math.min(run, 7) * 0.05)));
  }
  for (const w of weeks) if (w.start <= thisWeek && w.total > 0 && w.done / w.total >= 0.8) total += PET_WEEK_BONUS;
  const streak = prev && (prev === today || addDays(prev, 1) === today) ? run : 0;
  return { total, streak, week, weekCount };
}

/** 升到下一級需要的經驗：80 + 20 × 目前等級 */
export const petExpToNext = (level: number) => 80 + 20 * level;

export const PET_STAGE_NAMES = ['幼體', '成長期', '成熟期'] as const;

export function petLevel(total: number): { level: number; stage: 0 | 1 | 2; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(total));
  while (rest >= petExpToNext(level)) { rest -= petExpToNext(level); level++; }
  return { level, stage: level >= 6 ? 2 : level >= 3 ? 1 : 0, into: rest, need: petExpToNext(level) };
}

// ── 其他 ──────────────────────────────────────────

export const PET_FOODS = [['onigiri', '飯糰'], ['fish', '小魚'], ['apple', '蘋果'], ['cookie', '餅乾'], ['milk', '牛奶']] as const;
export type PetFood = (typeof PET_FOODS)[number][0];

/** 最愛的食物：由寵物 id 推算（不存、不同步） */
export function petFavoriteFood(petId: string): PetFood {
  let h = 0;
  for (const ch of petId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PET_FOODS[h % PET_FOODS.length][0];
}

export const PET_BALLS = [['tennis', '網球', 1], ['soccer', '足球', 0.8], ['yarn', '毛線球', 0.25], ['beach', '沙灘球', 1.3], ['basket', '籃球', 1.05]] as const;
export type PetBall = (typeof PET_BALLS)[number][0];

/** 依現在時間的時段（台北）：6–16 白天、16–19 黃昏、其他夜晚 */
export function petTimeOfDay(scene: Pick<PetScene, 'time'>, now: Date = new Date()): 'day' | 'dusk' | 'night' {
  if (scene.time !== 'auto') return scene.time;
  const h = new Date(now.getTime() + 8 * 3600000).getUTCHours();
  return h >= 6 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night';
}

/** 寵物台詞（只描述狀態與建議，不用罪惡感字眼） */
export function petLine(s: PetStatus): string {
  const l = petLook(s);
  if (s.full != null && l.full < 30) return '肚子有點餓…家裡有東西快用完了，要不要看看採購清單？';
  if (s.clean != null && l.clean < 30) return '窩有點亂，待辦清一清就乾淨了。';
  if (s.mood != null && l.mood < 20) return '這週的計劃還沒完成幾件，一起加油好嗎？';
  return ['有點沒精神…家裡有幾件逾期的待辦，一起處理就會好起來。', '還不錯！有幾件待辦可以順手做。', '今天家裡很整齊，心情超好！'][s.grade];
}
