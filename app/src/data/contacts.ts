import { cleanContact, contactActions, contactSearchText, normalizePhone, type ContactAction, type ContactFields, type LinkTarget } from '@home/shared';
import { liveRows, type SyncState } from './sync';

/**
 * 家庭通訊錄（issue 106）App 端資料。
 * - 一般聯絡人：明文欄位，經 mutations 寫進變更紀錄、同步給家人
 * - 私人聯絡人：ownerUserId＝本人，整包內容用個人帳金鑰加密成 sealed（同個人帳）；家人裝置只看到密文、不顯示
 * - 家庭成員：每位成員自動有一張卡（id＝member:<成員>），聯絡方式由本人填寫；預設不分享（存成本人的密文），
 *   本人打開「分享給家人」才以明文同步
 */

export const CONTACT_FIELDS = ['name', 'category', 'phones', 'line', 'whatsapp', 'telegram', 'messenger', 'email', 'address', 'note', 'emergency', 'links'] as const;

export interface ContactRow extends Partial<ContactFields> {
  id: string;
  ownerUserId?: string | null;
  sealed?: string | null;
  memberId?: string | null;
  shared?: boolean;
  isDeleted: boolean;
  createdBy: string | null;
}

export interface ContactView extends ContactFields {
  id: string;
  /** 私人聯絡人（只有本人看得到） */
  private: boolean;
  /** 家庭成員卡 */
  memberId: string | null;
  /** 成員卡：本人是否分享給家人 */
  shared: boolean;
  /** 成員卡是本人的（可以編輯） */
  mine: boolean;
}

export type PrivateOpener = <T>(sealed: string) => T | null;

export const memberContactId = (memberId: string) => `member:${memberId}`;

const plain = (r: ContactRow): ContactFields => cleanContact({ ...r, phones: Array.isArray(r.phones) ? r.phones : [] });

/** 這台看得到的聯絡人：成員卡在前（依成員順序），其餘依名稱 */
export function contactViews(s: SyncState, me: string | null, open: PrivateOpener): ContactView[] {
  const rows = liveRows<ContactRow>(s, 'contact');
  const byMember = new Map(rows.filter((r) => r.memberId).map((r) => [r.memberId!, r]));
  const out: ContactView[] = [];
  for (const m of liveRows<{ id: string; displayName: string }>(s, 'member')) {
    const r = byMember.get(m.id);
    const mine = m.id === me;
    let f: Partial<ContactFields> = {};
    let shared = false;
    // 只採用本人建立的成員卡（別人改不了，畫面也不提供）
    if (r && r.createdBy === m.id) {
      if (!r.ownerUserId && r.shared) { f = plain(r); shared = true; }
      else if (mine && r.ownerUserId === me && r.sealed) f = open<ContactFields>(r.sealed) ?? {};
    }
    const c = cleanContact({ ...f, name: m.displayName, category: 'family' });
    out.push({ ...c, id: memberContactId(m.id), private: false, memberId: m.id, shared, mine });
  }
  const others: ContactView[] = [];
  for (const r of rows) {
    if (r.memberId) continue;
    if (r.ownerUserId) {
      if (r.ownerUserId !== me || !r.sealed) continue;
      const f = open<ContactFields>(r.sealed);
      if (!f) continue;
      others.push({ ...cleanContact(f), id: r.id, private: true, memberId: null, shared: false, mine: true });
    } else {
      others.push({ ...plain(r), id: r.id, private: false, memberId: null, shared: true, mine: false });
    }
  }
  others.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant-TW'));
  return [...out, ...others];
}

/** 依分類篩選（all＝全部；家人＝成員卡＋分類家人） */
export function filterContacts(list: ContactView[], category: string): ContactView[] {
  if (category === 'all') return list;
  return list.filter((c) => c.category === category);
}

/** 緊急聯絡人（今天頁一鍵撥號）：有電話的 */
export const emergencyContacts = (list: ContactView[]) => list.filter((c) => c.emergency && c.phones.some((p) => normalizePhone(p.number)));

/** 連到某個物品／車輛／行程的聯絡人 */
export const linkedContacts = (list: ContactView[], type: LinkTarget, id: string) => list.filter((c) => c.links?.some((l) => l.type === type && l.id === id));

/** 動作圖示列（只顯示有填的） */
export const actionsOf = (c: ContactView): ContactAction[] => contactActions(c);

/** 搜尋（統一入口）：名稱、分類、電話各種寫法、帳號、備註 */
export function searchContacts(list: ContactView[], q: string): ContactView[] {
  const query = q.trim();
  if (!query) return [];
  const digits = query.replace(/\D/g, '');
  return list.filter((c) => {
    const text = contactSearchText(c);
    return text.includes(query) || (digits.length >= 4 && c.phones.some((p) => (normalizePhone(p.number)?.display ?? p.number).replace(/\D/g, '').includes(digits)));
  });
}

/**
 * 線上模型一律不送的通訊錄內容（docs/data-model.md §8）：名稱（從附加內容移除）與電話、帳號、Email（兩邊都遮）。
 * 只看這台看得到的聯絡人；私人聯絡人也算。
 */
export function contactForbidden(list: ContactView[]): { contacts: string[]; contactInfo: string[] } {
  const contacts: string[] = [];
  const contactInfo: string[] = [];
  for (const c of list) {
    if (!c.memberId) contacts.push(c.name);
    for (const p of c.phones) {
      contactInfo.push(p.number);
      const n = normalizePhone(p.number);
      if (n) contactInfo.push(n.dial, n.display, n.display.replace(/\D/g, ''), n.dial.replace(/^\+886/, '0'), n.dial.replace(/\D/g, ''));
    }
    for (const v of [c.line, c.whatsapp, c.telegram, c.messenger, c.email]) if (v) contactInfo.push(v, v.replace(/^[@~]/, ''));
  }
  return { contacts, contactInfo };
}
