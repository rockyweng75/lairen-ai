import type { OnlineRequest } from './online';

/**
 * 線上模型送出範圍的最後一道過濾（docs/data-model.md §8，#112）。
 * App 送出前把「一律不送」的內容拿掉，就算之後有人改了組裝 prompt 的程式也不會帶出去：
 * - 金鑰與權杖（家人分享的金鑰、自己的其他自備金鑰、親友圈金鑰、唯讀權杖）：使用者那句話與 App 附加的內容都遮掉
 * - 親友圈資料（其他家庭的物品名稱、暱稱、備註、留言）：從 App 附加的內容（system）移除；使用者自己打的字照送
 * - 目前位置：座標（使用者的話與附加內容都遮）、目前位置的鄉鎮區（附加內容移除）
 * - 通訊錄（#106）：電話、帳號、Email 兩邊都遮；聯絡人名稱從附加內容移除（使用者自己打的名字照送）
 * 送給服務本身驗證用的金鑰（標頭）不在這裡處理。
 */
export interface OnlineForbidden {
  secrets: string[];
  circle: string[];
  /** 自家的名稱（物品）：和親友圈物品同名時仍保留 */
  allow?: string[];
  coords?: Array<{ lat: number; lon: number }>;
  places?: string[];
  /** #106 通訊錄的名稱：從 App 附加的內容移除（自家物品同名時保留） */
  contacts?: string[];
  /** #106 通訊錄的電話（各種寫法）、通訊軟體帳號、Email：使用者的話與附加內容都遮 */
  contactInfo?: string[];
}
export type ScrubReason = 'secret' | 'circle' | 'location' | 'contact';
export const SCRUB_MARK: Record<ScrubReason, string> = { secret: '[已移除:金鑰]', circle: '[已移除:親友圈]', location: '[已移除:位置]', contact: '[已移除:聯絡人]' };

/** 座標樣式（緯度,經度，小數 3 位以上） */
// 分隔：標點（前後可有空白）或只有空白；兩種寫法互不重疊，避免回溯（CodeQL js/polynomial-redos）
const COORD_RE = /-?\d{1,3}\.\d{3,}(?:[ \t]*[,，、/][ \t]*|[ \t]+)-?\d{1,3}\.\d{3,}/g;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const uniq = (xs: string[], min: number) => [...new Set(xs.map((x) => (typeof x === 'string' ? x.trim() : '')).filter((x) => x.length >= min))].sort((a, b) => b.length - a.length);

function replaceAll(src: string, needles: string[], mark: string): { out: string; hit: boolean } {
  let out = src;
  let hit = false;
  for (const n of needles) {
    if (!out.includes(n)) continue;
    hit = true;
    out = out.replace(new RegExp(escape(n), 'g'), mark);
  }
  return { out, hit };
}

function coordStrings(coords: Array<{ lat: number; lon: number }>): string[] {
  const out: string[] = [];
  for (const c of coords) {
    for (const v of [c.lat, c.lon]) {
      if (!Number.isFinite(v)) continue;
      for (let d = 2; d <= 6; d++) out.push(v.toFixed(d));
    }
  }
  return out;
}

/** 過濾一次請求；回傳過濾後的請求與移除了哪些種類（畫面可提示） */
export function scrubOnlineRequest(req: OnlineRequest, f: OnlineForbidden): { req: OnlineRequest; removed: ScrubReason[] } {
  const removed = new Set<ScrubReason>();
  const allow = uniq(f.allow ?? [], 1);
  const secrets = uniq(f.secrets, 8);
  // 親友圈：2 字以上、不是自家名稱、也不是自家名稱的一部分（避免把「電鑽組」裡的「電鑽」挖掉）
  const circle = uniq(f.circle, 2).filter((c) => !allow.some((a) => a.includes(c)));
  const coords = uniq(coordStrings(f.coords ?? []), 4);
  const places = uniq(f.places ?? [], 2).filter((p) => !allow.some((a) => a.includes(p)));
  const contactInfo = uniq(f.contactInfo ?? [], 4);
  const contacts = uniq(f.contacts ?? [], 2).filter((c) => !allow.some((a) => a.includes(c)));

  const pass = (src: string, appended: boolean): string => {
    let s = src;
    let r = replaceAll(s, secrets, SCRUB_MARK.secret);
    s = r.out; if (r.hit) removed.add('secret');
    const before = s;
    s = s.replace(COORD_RE, SCRUB_MARK.location);
    if (s !== before) removed.add('location');
    // 座標只遮完整數字（小數 3 位以上），避免把一般數字（數量、日期）誤遮
    r = replaceAll(s, coords.filter((c) => /\.\d{3,}$/.test(c)), SCRUB_MARK.location);
    s = r.out; if (r.hit) removed.add('location');
    r = replaceAll(s, contactInfo, SCRUB_MARK.contact);
    s = r.out; if (r.hit) removed.add('contact');
    if (appended) {
      r = replaceAll(s, contacts, SCRUB_MARK.contact);
      s = r.out; if (r.hit) removed.add('contact');
      r = replaceAll(s, circle, SCRUB_MARK.circle);
      s = r.out; if (r.hit) removed.add('circle');
      r = replaceAll(s, places, SCRUB_MARK.location);
      s = r.out; if (r.hit) removed.add('location');
    }
    return s;
  };
  return { req: { ...req, system: pass(req.system, true), text: pass(req.text, false) }, removed: [...removed] };
}

/** 看起來是機密的欄位名稱（apiKey、clientSecret、token、privateKey、code、keys…） */
const SECRET_FIELD = /(key|secret|token|code|clientid|password|ring)/i;

/**
 * 從加密區的設定（任意 JSON）收集機密字串給 secrets 用：只收機密欄位底下、8 字以上的字串
 * （模型名稱、網址等一般設定不收，避免誤遮使用者的話）。
 */
export function secretStrings(v: unknown, out: string[] = [], depth = 0, inSecret = false): string[] {
  if (depth > 8 || v == null) return out;
  if (typeof v === 'string') { if (inSecret && v.length >= 8) out.push(v); return out; }
  if (Array.isArray(v)) { for (const x of v) secretStrings(x, out, depth + 1, inSecret); return out; }
  if (typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) secretStrings(x, out, depth + 1, inSecret || SECRET_FIELD.test(k));
  return out;
}
