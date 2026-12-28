import { describe, expect, it } from 'vitest';
import { ruleConfident, ruleParse, parseIntentJson, intentModuleKey } from '../src/ai/intent';
import {
  DEFAULT_PHONE_NORMAL, diagnosePhone, normalFromState, normalizePhoneNormal, PHONE_CHECK_KEYS, PHONE_SCOPE_KEYS, phoneCheckScope, phoneCheckSummary, phoneFixToast, undoAction,
  type PhoneScope, type PhoneState,
} from '../src/ai/phoneCheck';

const today = '2026-12-28';
const p = (s: string) => ruleParse(s, { today, items: ['衛生紙', '牛奶'] });

describe('#289 症狀 → 檢查主題（每組 ≥5 句）', () => {
  const cases: Record<PhoneScope, string[]> = {
    sound: ['手機怎麼都沒聲音', '聽不到電話', '鈴聲不響', '電話都不會響', '聲音變好小', '為什麼手機沒有聲音', '勿擾怎麼開著'],
    screen: ['螢幕好暗', '畫面變暗了', '螢幕看不清楚', '字變好小', '字太大了'],
    network: ['不能上網了', '沒辦法打電話', '沒有網路', 'LINE 傳不出去', 'wifi 連不上', '飛航模式怎麼關', '打不出去'],
    rotation: ['畫面一直轉', '螢幕自己會轉', '畫面轉不回來', '自動旋轉怎麼關', '畫面橫過來了'],
    torch: ['手電筒關不掉', '手電筒一直亮', '怎麼關手電筒', '閃光燈一直亮', '手電筒怎麼開著'],
    keyboard: ['打字變英文', '注音不見了', '鍵盤跑掉了', '不能打中文', '輸入法變了'],
    colors: ['畫面變黑白', '螢幕變成黑白的', '顏色怪怪的', '顏色反過來了', '手機變黑白'],
    notify: ['LINE 收不到通知', '收不到訊息', 'LINE 很慢才收到', '通知都沒跳', '省電模式開著'],
    location: ['地圖找不到我在哪', '沒有定位', '定位不見了', 'GPS 不能用', '導航找不到我'],
    storage: ['不能拍照', '空間不夠', '容量滿了', '記憶體不足', '照片存不了'],
    all: ['手機怪怪的', '幫我檢查手機', '手機健檢', '手機恢復正常', '不小心按到什麼'],
  };
  for (const [scope, list] of Object.entries(cases) as Array<[PhoneScope, string[]]>) {
    it(scope, () => {
      expect(list.length).toBeGreaterThanOrEqual(5);
      expect(list.map((s) => [s, phoneCheckScope(s)])).toEqual(list.map((s) => [s, scope]));
      for (const s of list) {
        const r = p(s);
        expect(r).toMatchObject({ intent: 'phone_check', phoneScope: scope });
        expect(ruleConfident(r)).toBe(true);
      }
    });
  }
  it('易混淆的句子不是手機設定', () => {
    for (const s of ['打電話給媽媽', '傳 LINE 給媽媽', '撥給爸爸', '網路費 599', '手機殼 350', '買了衛生紙 199 元', '計時 10 分鐘', '開藍牙喇叭', '今天天氣如何', '拍照記效期']) {
      expect([s, phoneCheckScope(s)]).toEqual([s, null]);
      expect([s, p(s).intent]).not.toEqual([s, 'phone_check']);
    }
  });
  it('不屬於模組；模型輸出要有 phone_scope', () => {
    expect(intentModuleKey({ intent: 'phone_check' })).toBeNull();
    expect(parseIntentJson('{"intent":"phone_check","phone_scope":"sound"}')).toMatchObject({ ok: true, intent: { phoneScope: 'sound' } });
    expect(parseIntentJson('{"intent":"phone_check"}').ok).toBe(false);
  });
  it('主題涵蓋的項目；全部是 14 項', () => {
    expect(PHONE_SCOPE_KEYS.sound).toEqual(['volume', 'dnd', 'bluetooth']);
    expect(PHONE_SCOPE_KEYS.all).toHaveLength(14);
    expect(new Set(PHONE_CHECK_KEYS).size).toBe(14);
  });
});

const normal = DEFAULT_PHONE_NORMAL;
const fine: PhoneState = {
  ringVolume: 0.6, mediaVolume: 0.5, ringerMode: 'normal', dnd: false, brightness: 0.5, autoBrightness: false, autoRotate: false, fontScale: 1.3,
  audioOutput: 'speaker', airplane: false, online: true, wifi: true, mobile: true, powerSave: false, torch: false, keyboardId: 'gboard', keyboardLabel: 'Gboard', keyboardLocale: 'zh_TW',
  grayscale: false, inversion: false, location: true, freeBytes: 8 * 1024 ** 3, canWriteSettings: true, canDnd: true,
};
const all = PHONE_CHECK_KEYS;

describe('#289 判斷', () => {
  it('都正常：不列字的大小（沒設定正常值），其他 13 項 ok', () => {
    const f = diagnosePhone(fine, normal, all);
    expect(f).toHaveLength(13);
    expect(f.every((x) => x.status === 'ok')).toBe(true);
    expect(phoneCheckSummary(f)).toBe('檢查了 13 項，都正常。');
  });
  it('讀不到的項目不列', () => {
    expect(diagnosePhone({ torch: true }, normal, all).map((x) => x.key)).toEqual(['torch']);
    expect(phoneCheckSummary([])).toBe('這支手機讀不到這幾項設定。');
  });
  it('音量：低於 10% 或靜音／震動算異常，直接調回正常值', () => {
    expect(diagnosePhone({ ...fine, ringVolume: 0.1 }, normal, ['volume'])[0].status).toBe('ok');
    const low = diagnosePhone({ ...fine, ringVolume: 0.05 }, normal, ['volume'])[0];
    expect(low).toMatchObject({ status: 'bad', detail: '鈴聲只有 5%', fix: { kind: 'direct', button: '調回 70%', action: { type: 'volume', ring: 0.7, media: 0.5, to: 0.7 } } });
    const silent = diagnosePhone({ ...fine, ringerMode: 'silent' }, normal, ['volume'])[0];
    expect(silent).toMatchObject({ status: 'bad', detail: '鈴聲是靜音', fix: { action: { ringerMode: 'normal', ring: 0.7 } } });
    expect(diagnosePhone({ ...fine, ringerMode: 'vibrate' }, normal, ['volume'])[0].detail).toBe('鈴聲是震動，不會響');
    const media = diagnosePhone({ ...fine, mediaVolume: 0 }, normal, ['volume'])[0];
    expect(media).toMatchObject({ status: 'bad', fix: { action: { ring: 0.6, media: 0.7 } } });
    expect(media.detail).toContain('媒體音量只有 0%');
  });
  it('亮度：手動且低於 15% 才算；預設調回自動；沒權限第一次要權限、被拒改引導', () => {
    expect(diagnosePhone({ ...fine, brightness: 0.05, autoBrightness: true }, normal, ['brightness'])[0].status).toBe('ok');
    expect(diagnosePhone({ ...fine, brightness: 0.15 }, normal, ['brightness'])[0].status).toBe('ok');
    const dark = diagnosePhone({ ...fine, brightness: 0.05 }, normal, ['brightness'])[0];
    expect(dark).toMatchObject({ status: 'bad', detail: '只有 5%，很暗', fix: { kind: 'direct', button: '調回自動', action: { type: 'brightness', value: 'auto' } } });
    expect(dark.fix).not.toHaveProperty('needs');
    const noPerm = diagnosePhone({ ...fine, brightness: 0.05, canWriteSettings: false }, normal, ['brightness'])[0];
    expect(noPerm.fix).toMatchObject({ kind: 'direct', needs: 'writeSettings', guide: { panel: 'display' } });
    const declined = diagnosePhone({ ...fine, brightness: 0.05, canWriteSettings: false }, normal, ['brightness'], { declined: new Set(['writeSettings']) })[0];
    expect(declined.fix).toMatchObject({ kind: 'guide', guide: { panel: 'display', button: '打開顯示設定' } });
    const pct = diagnosePhone({ ...fine, brightness: 0.05 }, { ...normal, brightness: 0.6 }, ['brightness'])[0];
    expect(pct.fix).toMatchObject({ button: '調回 60%', action: { value: 0.6 } });
  });
  it('勿擾：開著就關；沒勿擾權限要權限', () => {
    expect(diagnosePhone({ ...fine, dnd: true }, normal, ['dnd'])[0].fix).toMatchObject({ kind: 'direct', action: { type: 'dnd', on: false }, button: '關掉' });
    expect(diagnosePhone({ ...fine, dnd: true, canDnd: false }, normal, ['dnd'])[0].fix).toMatchObject({ needs: 'dnd', guide: { panel: 'dnd' } });
  });
  it('旋轉：和正常值不同才算', () => {
    expect(diagnosePhone({ ...fine, autoRotate: true }, normal, ['rotation'])[0]).toMatchObject({ status: 'bad', detail: '開著，畫面會一直轉', fix: { action: { type: 'rotation', on: false }, button: '關掉' } });
    expect(diagnosePhone({ ...fine, autoRotate: true }, { ...normal, autoRotate: true }, ['rotation'])[0].status).toBe('ok');
  });
  it('字的大小：設定正常值後才查，差超過一級算異常，只能引導', () => {
    const n = { ...normal, fontScale: 1.3 };
    expect(diagnosePhone({ ...fine, fontScale: 1.15 }, n, ['fontScale'])[0].status).toBe('ok');
    expect(diagnosePhone({ ...fine, fontScale: 0.85 }, n, ['fontScale'])[0]).toMatchObject({ status: 'bad', detail: '比平常小很多', fix: { kind: 'guide', guide: { panel: 'font' } } });
  });
  it('只能引導的：藍牙、飛航、網路、顏色、省電、定位、儲存空間；步驟最後都會自動重查', () => {
    const s: PhoneState = { ...fine, audioOutput: 'bluetooth', audioDeviceName: '小米耳機', airplane: true, online: false, grayscale: true, powerSave: true, location: false, freeBytes: 300 * 1024 ** 2 };
    const f = diagnosePhone(s, normal, all);
    const by = Object.fromEntries(f.map((x) => [x.key, x]));
    expect(by.bluetooth).toMatchObject({ status: 'warn', detail: '聲音跑到「小米耳機」', fix: { kind: 'guide', guide: { panel: 'bluetooth' } } });
    expect(by.airplane.fix).toMatchObject({ kind: 'guide', guide: { panel: 'internet', button: '打開設定關掉飛航模式' } });
    expect(by.network).toMatchObject({ status: 'bad', detail: '飛航模式關掉後就會恢復' });
    expect(by.network.fix).toBeUndefined();
    expect(by.colors.detail).toBe('變成黑白（灰階）');
    expect(by.storage.detail).toBe('只剩 300 MB，可能不能拍照');
    for (const x of f) if (x.fix?.kind === 'guide') expect(x.fix.guide.steps.at(-1)).toBe('回到來人，會自動再檢查一次');
    expect(phoneCheckSummary(f)).toBe(`找到 ${f.filter((x) => x.status !== 'ok').length} 個問題，要到手機設定改，跟著下面的步驟做。`);
    expect(diagnosePhone({ ...fine, online: false, wifi: false, mobile: false }, normal, ['network'])[0].detail).toBe('Wi‑Fi 和行動數據都關著');
  });
  it('手電筒直接關；輸入法不是中文就跳出選單', () => {
    expect(diagnosePhone({ ...fine, torch: true }, normal, ['torch'])[0].fix).toMatchObject({ kind: 'direct', action: { type: 'torch', on: false } });
    const kb = diagnosePhone({ ...fine, keyboardLocale: 'en_US', keyboardLabel: 'Gboard 英文' }, normal, ['keyboard'])[0];
    expect(kb).toMatchObject({ status: 'bad', detail: '目前是「Gboard 英文」，不能打中文', fix: { kind: 'direct', action: { type: 'keyboard' }, button: '換回注音' } });
  });
  it('總結：混合直接調與引導', () => {
    const f = diagnosePhone({ ...fine, torch: true, airplane: true }, normal, all);
    expect(phoneCheckSummary(f)).toBe('找到 2 個問題：1 個按一下就能調回來，其他的跟著步驟做。');
    expect(phoneCheckSummary(diagnosePhone({ ...fine, torch: true, dnd: true }, normal, all))).toBe('找到 2 個問題，按一下就能調回來。');
  });
});

describe('#289 復原與提示列', () => {
  it('復原退回調整前的值', () => {
    const before: PhoneState = { ...fine, ringVolume: 0, ringerMode: 'silent', dnd: true, brightness: 0.05, autoRotate: true, torch: true };
    expect(undoAction({ type: 'volume', ring: 0.7, media: 0.5, ringerMode: 'normal', to: 0.7 }, before)).toEqual({ type: 'volume', ring: 0, media: 0.5, ringerMode: 'silent', to: 0 });
    expect(undoAction({ type: 'dnd', on: false }, before)).toEqual({ type: 'dnd', on: true });
    expect(undoAction({ type: 'brightness', value: 'auto' }, before)).toEqual({ type: 'brightness', value: 0.05 });
    expect(undoAction({ type: 'brightness', value: 0.6 }, { autoBrightness: true })).toEqual({ type: 'brightness', value: 'auto' });
    expect(undoAction({ type: 'rotation', on: false }, before)).toEqual({ type: 'rotation', on: true });
    expect(undoAction({ type: 'torch', on: false }, before)).toEqual({ type: 'torch', on: true });
    expect(undoAction({ type: 'keyboard' }, before)).toBeNull();
  });
  it('提示列用完成式', () => {
    expect(phoneFixToast([{ type: 'volume', ring: 0.7, media: 0.5, to: 0.7 }, { type: 'dnd', on: false }])).toBe('已調回音量 70%、關掉勿擾');
    expect(phoneFixToast([{ type: 'brightness', value: 'auto' }, { type: 'torch', on: false }])).toBe('已調回自動亮度、關掉手電筒');
    expect(phoneFixToast([{ type: 'keyboard' }])).toBe('');
  });
});

describe('#289 正常值', () => {
  it('預設：音量 70%、自動亮度、旋轉關、不查字的大小', () => {
    expect(DEFAULT_PHONE_NORMAL).toEqual({ ringVolume: 0.7, mediaVolume: 0.7, brightness: 'auto', autoRotate: false, fontScale: null });
    expect(normalizePhoneNormal(null)).toEqual(DEFAULT_PHONE_NORMAL);
  });
  it('讀回的值不信任：範圍外改回預設、不低於 30%', () => {
    expect(normalizePhoneNormal({ ringVolume: 5, mediaVolume: 0.05, brightness: 0.01, autoRotate: 'x' as never, fontScale: 9 })).toEqual({ ringVolume: 1, mediaVolume: 0.3, brightness: 0.2, autoRotate: false, fontScale: null });
  });
  it('用現在的設定：太低的項目不採用', () => {
    expect(normalFromState({ ...fine, ringVolume: 0.05, autoBrightness: true, fontScale: 1.15, autoRotate: true }, DEFAULT_PHONE_NORMAL)).toEqual({ ringVolume: 0.7, mediaVolume: 0.5, brightness: 'auto', autoRotate: true, fontScale: 1.15 });
    expect(normalFromState({ ...fine, brightness: 0.05 }, DEFAULT_PHONE_NORMAL).brightness).toBe('auto');
    expect(normalFromState({ ...fine, brightness: 0.4 }, DEFAULT_PHONE_NORMAL).brightness).toBe(0.4);
  });
});
