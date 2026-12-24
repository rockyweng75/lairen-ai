/**
 * 連結指令（#110）：讓捷徑、Tasker、其他 App 用 lairen:// 呼叫來人。
 * 只帶入、不自動寫入：解析出的指令一律交給「來人」面板，寫入類一律產生確認卡並標示「來自其他 App 的指令」。
 * 外部輸入不可信：長度上限、去除控制字元、拒絕金鑰與同步設定類參數、未知指令與參數一律拒絕。
 */
import { NAV_TARGETS, type NavTarget } from './ai/intentCatalog';

export const LINK_SCHEME = 'lairen';

export type LifeLinkSource = 'weather' | 'air' | 'oil' | 'invoice' | 'suspension' | 'transit' | 'holiday';
export const LIFE_LINK_SOURCES: Record<LifeLinkSource, { label: string; href: string }> = {
  weather: { label: '天氣', href: '/life' },
  air: { label: '空氣品質', href: '/life' },
  oil: { label: '油價', href: '/life/oil' },
  invoice: { label: '發票對獎', href: '/life/invoice' },
  suspension: { label: '停班停課', href: '/life/suspension' },
  transit: { label: '交通', href: '/life/transit' },
  holiday: { label: '放假與補班', href: '/life' },
};

/** 外部可以直接開的畫面（家計簿只開共用帳；個人帳內容不能由外部開啟） */
export const LINK_SCREENS = ['ledger', 'items', 'shopping', 'plans', 'vehicle', 'life', 'contacts', 'pet', 'tools', 'messages', 'due', 'notifications'] as const;
export type LinkScreen = (typeof LINK_SCREENS)[number];

export type LinkCommand =
  | { kind: 'ask'; text: string | null; voice: boolean; photo: boolean }
  | { kind: 'record'; text: string | null }
  | { kind: 'add-shopping'; item: string | null; qty: number | null; unit: string | null }
  | { kind: 'search'; q: string }
  | { kind: 'open'; screen: LinkScreen }
  | { kind: 'life'; source: LifeLinkSource };

export const LINK_LIMITS = { text: 200, item: 40, unit: 8, q: 60, url: 1024 } as const;

/** 各指令接受的參數（其他參數一律拒絕） */
const ALLOWED: Record<LinkCommand['kind'], string[]> = {
  ask: ['text', 'voice', 'photo'],
  record: ['text'],
  'add-shopping': ['item', 'qty', 'unit'],
  search: ['q'],
  open: [],
  life: [],
};

/** 金鑰、同步、家庭設定類參數名稱：出現就整個拒絕（不嘗試忽略） */
const FORBIDDEN_PARAM = /key|token|secret|password|passwd|pass|auth|relay|sync|household|invite|seed|backup|pin|cred|session|cookie|bearer/i;
/** 看起來像金鑰或權杖的值（API 金鑰、長串 base64／hex、JWT） */
const KEYLIKE_VALUE = /\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+|[A-Za-z0-9+/_-]{40,}={0,2}|[0-9a-f]{32,})\b/;

/** 去掉控制字元與方向控制字元，合併空白 */
export function cleanLinkText(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim();
}

export type LinkResult = { ok: true; command: LinkCommand } | { ok: false; reason: string };

const fail = (reason: string): LinkResult => ({ ok: false, reason });

/**
 * 解析連結指令：`lairen://ask?text=…`、`lairen:///ask?…`，或 App Links／路由形式 `https://…/ask?…`、`/ask?…`。
 */
export function parseLairenLink(raw: string): LinkResult {
  if (typeof raw !== 'string' || !raw.trim()) return fail('連結是空的');
  if (raw.length > LINK_LIMITS.url) return fail('連結太長');
  let rest = raw.trim();
  const scheme = rest.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (scheme) {
    const s = scheme[1].toLowerCase();
    if (s === LINK_SCHEME) rest = rest.slice(scheme[0].length);
    else if (s === 'https') rest = rest.slice(scheme[0].length).replace(/^[^/?#]*/, ''); // App Links：只看路徑
    else return fail('不支援的連結');
  }
  rest = rest.replace(/^\/+/, '').replace(/#.*$/, '');
  const qi = rest.indexOf('?');
  const pathPart = qi >= 0 ? rest.slice(0, qi) : rest;
  const query = qi >= 0 ? rest.slice(qi + 1) : '';
  let segs: string[];
  try { segs = pathPart.split('/').filter(Boolean).map((x) => decodeURIComponent(x)); } catch { return fail('連結格式錯誤'); }
  const params = new Map<string, string>();
  if (query) {
    for (const pair of query.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      let k: string; let v: string;
      try {
        k = decodeURIComponent((eq >= 0 ? pair.slice(0, eq) : pair).replace(/\+/g, ' '));
        v = decodeURIComponent((eq >= 0 ? pair.slice(eq + 1) : '').replace(/\+/g, ' '));
      } catch { return fail('連結格式錯誤'); }
      if (FORBIDDEN_PARAM.test(k)) return fail('不接受金鑰或同步設定類參數');
      if (params.has(k)) return fail(`參數重複：${k}`);
      params.set(k, v);
    }
  }
  for (const v of params.values()) if (KEYLIKE_VALUE.test(v)) return fail('不接受金鑰或同步設定類參數');
  const kind = segs[0] as LinkCommand['kind'] | undefined;
  if (!kind || !(kind in ALLOWED)) return fail('不認得的指令');
  for (const k of params.keys()) if (!ALLOWED[kind].includes(k)) return fail(`不認得的參數：${k}`);
  const text = (k: string, max: number): string | null | 'tooLong' => {
    const v = params.get(k);
    if (v == null) return null;
    const c = cleanLinkText(v);
    if (c.length > max) return 'tooLong';
    return c || null;
  };
  const flag = (k: string) => ['1', 'true', 'yes'].includes((params.get(k) ?? '').toLowerCase());

  switch (kind) {
    case 'ask': case 'record': {
      if (segs.length > 1) return fail('不認得的指令');
      const t = text('text', LINK_LIMITS.text);
      if (t === 'tooLong') return fail(`文字超過 ${LINK_LIMITS.text} 字`);
      return { ok: true, command: kind === 'ask' ? { kind, text: t, voice: flag('voice'), photo: flag('photo') } : { kind, text: t } };
    }
    case 'add-shopping': {
      if (segs.length > 1) return fail('不認得的指令');
      const item = text('item', LINK_LIMITS.item);
      if (item === 'tooLong') return fail(`品項超過 ${LINK_LIMITS.item} 字`);
      const unit = text('unit', LINK_LIMITS.unit);
      if (unit === 'tooLong') return fail(`單位超過 ${LINK_LIMITS.unit} 字`);
      const rawQty = params.get('qty');
      let qty: number | null = null;
      if (rawQty != null && rawQty.trim() !== '') {
        if (!/^\d{1,4}(\.\d{1,2})?$/.test(rawQty.trim())) return fail('數量格式錯誤');
        qty = Number(rawQty);
        if (!(qty > 0 && qty <= 9999)) return fail('數量需在 1–9999');
      }
      return { ok: true, command: { kind, item, qty, unit } };
    }
    case 'search': {
      if (segs.length > 1) return fail('不認得的指令');
      const q = text('q', LINK_LIMITS.q);
      if (q === 'tooLong') return fail(`搜尋文字超過 ${LINK_LIMITS.q} 字`);
      if (!q) return fail('缺少搜尋文字');
      return { ok: true, command: { kind, q } };
    }
    case 'open': {
      const screen = segs[1] as LinkScreen | undefined;
      if (segs.length !== 2 || !screen || !(LINK_SCREENS as readonly string[]).includes(screen)) return fail('不認得的畫面');
      return { ok: true, command: { kind, screen } };
    }
    case 'life': {
      const source = segs[1] as LifeLinkSource | undefined;
      if (segs.length !== 2 || !source || !(source in LIFE_LINK_SOURCES)) return fail('不認得的生活資訊');
      return { ok: true, command: { kind, source } };
    }
    default:
      return fail('不認得的指令');
  }
}

/** 畫面對應的路由（家計簿只開共用帳） */
export const linkScreenHref = (s: LinkScreen): string => NAV_TARGETS[s as NavTarget].href;
/** 畫面所屬模組（模組沒開啟時不開；null＝核心畫面） */
export const linkScreenModule = (s: LinkScreen) => NAV_TARGETS[s as NavTarget].module;

/** 回報日誌只記指令類型，不記參數內容 */
export const linkLogLabel = (r: LinkResult): string => (r.ok ? `link:${r.command.kind}` : 'link:rejected');

/** 說明頁：所有指令與範例（設定 → 進階 → 連結指令） */
export const LINK_EXAMPLES: Array<{ title: string; url: string; note: string }> = [
  { title: '問來人', url: 'lairen://ask?text=衛生紙還剩幾包', note: '開來人面板並帶入文字，照一般判斷回答' },
  { title: '問來人（直接聆聽）', url: 'lairen://ask?voice=1', note: '開面板後直接聽你說' },
  { title: '拍照記帳', url: 'lairen://ask?photo=1', note: '開面板後開相機辨識收據' },
  { title: '記一筆／記採購', url: 'lairen://record?text=午餐 120', note: '產生確認卡，確認後才寫入；不帶文字時開快速記帳' },
  { title: '加入採購', url: 'lairen://add-shopping?item=衛生紙&qty=2&unit=串', note: '產生確認卡，確認後才加入採購清單' },
  { title: '搜尋', url: 'lairen://search?q=電池', note: '開來人面板並搜尋' },
  { title: '開畫面', url: 'lairen://open/ledger', note: `可用：${LINK_SCREENS.join('、')}` },
  { title: '生活資訊', url: 'lairen://life/weather', note: `可用：${Object.keys(LIFE_LINK_SOURCES).join('、')}` },
];
