/**
 * #289 手機設定小幫手：長輩不小心改到的手機設定（靜音、螢幕變暗、飛航模式…），說出症狀就檢查並還原。
 * 這裡是純函式（症狀 → 檢查哪幾項、讀到的狀態 → 判斷與還原方式、復原、提示列文字）；
 * 讀寫設定由 App 的原生模組 expo-phone-settings（Android）負責。
 * 一律在手機上處理：不送線上模型、不寫變更紀錄、不同步。
 */

/** 14 項檢查（卡片依這個順序列出） */
export type PhoneCheckKey =
  | 'volume' | 'dnd' | 'bluetooth' | 'brightness' | 'fontScale' | 'colors' | 'rotation'
  | 'airplane' | 'network' | 'battery' | 'torch' | 'keyboard' | 'location' | 'storage';

export const PHONE_CHECK_KEYS: readonly PhoneCheckKey[] = ['volume', 'dnd', 'bluetooth', 'brightness', 'fontScale', 'colors', 'rotation', 'airplane', 'network', 'battery', 'torch', 'keyboard', 'location', 'storage'];

export const PHONE_CHECK_LABEL: Record<PhoneCheckKey, string> = {
  volume: '音量', dnd: '勿擾模式', bluetooth: '藍牙', brightness: '螢幕亮度', fontScale: '字的大小', colors: '畫面顏色', rotation: '螢幕自動旋轉',
  airplane: '飛航模式', network: '網路', battery: '省電模式', torch: '手電筒', keyboard: '輸入法', location: '定位', storage: '儲存空間',
};

/** 症狀主題（意圖欄位 phone_scope） */
export type PhoneScope = 'sound' | 'screen' | 'network' | 'rotation' | 'torch' | 'keyboard' | 'colors' | 'notify' | 'location' | 'storage' | 'all';
export const PHONE_SCOPES: readonly PhoneScope[] = ['sound', 'screen', 'network', 'rotation', 'torch', 'keyboard', 'colors', 'notify', 'location', 'storage', 'all'];

export const PHONE_SCOPE_LABEL: Record<PhoneScope, string> = {
  sound: '聲音', screen: '螢幕', network: '網路與電話', rotation: '畫面旋轉', torch: '手電筒', keyboard: '輸入法', colors: '畫面顏色', notify: '通知', location: '定位', storage: '儲存空間', all: '手機',
};

export const PHONE_SCOPE_KEYS: Record<PhoneScope, readonly PhoneCheckKey[]> = {
  sound: ['volume', 'dnd', 'bluetooth'],
  screen: ['brightness', 'fontScale'],
  network: ['airplane', 'network'],
  rotation: ['rotation'],
  torch: ['torch'],
  keyboard: ['keyboard'],
  colors: ['colors'],
  notify: ['battery', 'network'],
  location: ['location'],
  storage: ['storage'],
  all: PHONE_CHECK_KEYS,
};

// ── 症狀 → 主題（內建規則；順序：越具體越前面，「手機怪怪的」最後） ──
const SCOPE_RULES: Array<[PhoneScope, RegExp]> = [
  ['torch', /手電筒|閃光燈(一直|關不|沒關)/],
  ['keyboard', /打字變(成)?英文|變(成)?英文(鍵盤)?|(鍵盤|輸入法)(變|跑|不見|怪|亂)|注音(不見|沒了|跑掉|消失|打不出)|(不能|沒辦法|無法)打中文|打不出中文/i],
  ['colors', /(畫面|螢幕|手機)?(變|成)(了)?黑白|黑白的|顏色(怪|反|變|不對|跑掉)|色彩反轉|灰階/],
  ['rotation', /(畫面|螢幕)(一直|自己|會|亂)+轉|轉不(回來|過來)|自動旋轉|(畫面|螢幕)(橫|倒)(過來|掉|的)|(畫面|螢幕)變橫/],
  ['storage', /空間(不夠|不足|滿|快滿|快沒)|容量(滿|不足|不夠|快滿)|記憶體(滿|不夠|不足)|(不能|沒辦法|無法)拍照|照片存不(了|進去)/],
  ['location', /(地圖|導航|google\s*map).{0,6}找不到我|找不到我在哪|(沒有|沒)定位|定位(不見|關|不準|沒開|壞)|GPS/i],
  ['notify', /(LINE|line|Line|訊息|通知).{0,4}(收不到|很慢才|都沒(有)?跳|不會跳|沒有跳|晚到)|收不到(通知|訊息|LINE|line)|省電模式/],
  ['network', /(不能|沒辦法|無法)(上網|打電話|打出去|傳LINE|傳訊息)|上不了網|(沒有|沒)網路|網路(斷|不通|壞|連不上|怪|不能用|不見)|連不上(網|wifi|WiFi|Wi-Fi)|(wifi|WiFi|Wi-Fi)(連不上|不見|斷|沒了)|(LINE|line|Line)(傳不出去|傳不出|不能傳)|打不出去|電話打不出|飛航模式|沒有訊號|沒訊號/i],
  ['sound', /(沒(有)?|聽不到)聲音|聽不(到|見)(電話|鈴聲|來電|人家講話|對方)?|(鈴聲|電話|手機)(都)?不(會)?響|靜音|(聲音|音量)(變得?)?(太|很|好)?(小|不見|沒了)|勿擾/],
  ['screen', /(螢幕|畫面)(好|很|太|變|變得)?暗|(螢幕|畫面)看不清楚|看不清楚(螢幕|畫面)|字(變|變得|好|太|很)(好)?(小|大)|字變(好)?(小|大)/],
  ['all', /手機(怪怪|怪|有問題|壞了|不對勁|設定(跑掉|亂掉|跑了)|跑掉|亂掉)|(幫我)?檢查(一下)?(我的)?手機|手機健檢|手機.{0,4}恢復正常|^(幫我)?恢復正常|(不小心|誤)(按到|點到|碰到|動到)/],
];

/** 一句話是不是在說手機設定出問題；回傳主題，不是時 null */
export function phoneCheckScope(text: string): PhoneScope | null {
  const t = text.replace(/\s+/g, '');
  if (!t) return null;
  // 「傳 LINE 給媽媽」「打電話給管理室」：聯絡，不是手機壞掉
  if (/給\s*\S/.test(t) && !/(不能|沒辦法|無法|打不出|傳不出)/.test(t)) return null;
  for (const [scope, re] of SCOPE_RULES) if (re.test(t)) return scope;
  return null;
}

// ── 狀態、正常值 ──

/** 原生模組讀到的狀態；讀不到的欄位不給（那一項就不顯示） */
export interface PhoneState {
  /** 0～1 */
  ringVolume?: number;
  mediaVolume?: number;
  ringerMode?: 'normal' | 'vibrate' | 'silent';
  dnd?: boolean;
  /** 0～1 */
  brightness?: number;
  autoBrightness?: boolean;
  autoRotate?: boolean;
  fontScale?: number;
  audioOutput?: 'speaker' | 'bluetooth' | 'wired' | 'other';
  audioDeviceName?: string | null;
  airplane?: boolean;
  online?: boolean;
  wifi?: boolean;
  mobile?: boolean;
  powerSave?: boolean;
  torch?: boolean;
  keyboardId?: string;
  keyboardLabel?: string;
  /** 目前輸入法的語言（zh_TW、en_US…） */
  keyboardLocale?: string;
  grayscale?: boolean;
  inversion?: boolean;
  location?: boolean;
  freeBytes?: number;
  /** 特殊權限：修改系統設定（亮度、旋轉）、勿擾權限 */
  canWriteSettings?: boolean;
  canDnd?: boolean;
}

/** 正常值：只存在這台裝置（`phone.normal`），不同步、不寫變更紀錄 */
export interface PhoneNormal {
  ringVolume: number;
  mediaVolume: number;
  brightness: 'auto' | number;
  autoRotate: boolean;
  /** null＝不檢查字的大小（設定後才查） */
  fontScale: number | null;
}

export const DEFAULT_PHONE_NORMAL: PhoneNormal = { ringVolume: 0.7, mediaVolume: 0.7, brightness: 'auto', autoRotate: false, fontScale: null };

/** 判斷閾值（擁有者 2026-12-28 決定） */
export const PHONE_THRESHOLDS = { volume: 0.1, brightness: 0.15, fontStep: 0.15, freeBytes: 1024 ** 3 } as const;

const ratio = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/** 讀回的正常值不信任：範圍外改回預設 */
export function normalizePhoneNormal(raw: Partial<PhoneNormal> | null | undefined): PhoneNormal {
  const d = DEFAULT_PHONE_NORMAL;
  if (!raw || typeof raw !== 'object') return { ...d };
  const ring = ratio(raw.ringVolume, d.ringVolume);
  const media = ratio(raw.mediaVolume, d.mediaVolume);
  const brightness = raw.brightness === 'auto' ? 'auto' : typeof raw.brightness === 'number' && Number.isFinite(raw.brightness) ? Math.min(1, Math.max(0.2, raw.brightness)) : d.brightness;
  const fs = raw.fontScale;
  return {
    // 正常值本身不能低於異常門檻，否則「調回」等於沒調
    ringVolume: Math.max(ring, 0.3),
    mediaVolume: Math.max(media, 0.3),
    brightness,
    autoRotate: typeof raw.autoRotate === 'boolean' ? raw.autoRotate : d.autoRotate,
    fontScale: typeof fs === 'number' && Number.isFinite(fs) && fs >= 0.7 && fs <= 2.2 ? fs : null,
  };
}

/** 「用現在的設定當正常值」：目前狀態太低的項目不採用（維持原值） */
export function normalFromState(s: PhoneState, prev: PhoneNormal): PhoneNormal {
  const okVol = (v: number | undefined) => v != null && v >= 0.3;
  return normalizePhoneNormal({
    ringVolume: okVol(s.ringVolume) ? s.ringVolume : prev.ringVolume,
    mediaVolume: okVol(s.mediaVolume) ? s.mediaVolume : prev.mediaVolume,
    brightness: s.autoBrightness ? 'auto' : s.brightness != null && s.brightness >= 0.2 ? s.brightness : prev.brightness,
    autoRotate: s.autoRotate ?? prev.autoRotate,
    fontScale: s.fontScale ?? prev.fontScale,
  });
}

// ── 判斷 ──

/** App 能直接做的動作 */
export type PhoneAction =
  /** to＝提示列顯示的百分比；ringerMode 有給時一併切換鈴聲模式 */
  | { type: 'volume'; ring: number; media: number; ringerMode?: 'normal' | 'vibrate' | 'silent'; to: number }
  | { type: 'dnd'; on: boolean }
  | { type: 'brightness'; value: 'auto' | number }
  | { type: 'rotation'; on: boolean }
  | { type: 'torch'; on: boolean }
  | { type: 'keyboard' };

/** 系統設定頁（原生模組 openPanel） */
export type PhonePanel = 'internet' | 'wifi' | 'bluetooth' | 'display' | 'font' | 'dnd' | 'accessibility' | 'battery' | 'location' | 'storage' | 'sound' | 'keyboard' | 'writeSettings' | 'dndAccess';

export type PhonePermission = 'writeSettings' | 'dnd';

export interface PhoneGuide { panel: PhonePanel; button: string; steps: string[] }

export type PhoneFix =
  /** 直接調；needs＝要先開特殊權限（第一次按時說明並開權限頁） */
  | { kind: 'direct'; action: PhoneAction; button: string; needs?: PhonePermission; guide?: PhoneGuide }
  | { kind: 'guide'; guide: PhoneGuide };

export interface PhoneFinding {
  key: PhoneCheckKey;
  label: string;
  status: 'ok' | 'bad' | 'warn';
  detail: string;
  fix?: PhoneFix;
}

export interface DiagnoseOpts {
  /** 已經請求過、被拒絕的權限：不再要求，改成引導 */
  declined?: ReadonlySet<PhonePermission>;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const BACK = '回到來人，會自動再檢查一次';
const guide = (panel: PhonePanel, button: string, ...steps: string[]): PhoneGuide => ({ panel, button, steps: ['按下面的大按鈕', ...steps, BACK] });

function needOrGuide(action: PhoneAction, button: string, has: boolean | undefined, perm: PhonePermission, g: PhoneGuide, opts: DiagnoseOpts): PhoneFix {
  if (has) return { kind: 'direct', action, button };
  if (opts.declined?.has(perm)) return { kind: 'guide', guide: g };
  return { kind: 'direct', action, button, needs: perm, guide: g };
}

/** 讀到的狀態＋正常值 → 每一項的判斷（讀不到的項目不列） */
export function diagnosePhone(s: PhoneState, normal: PhoneNormal, keys: readonly PhoneCheckKey[], opts: DiagnoseOpts = {}): PhoneFinding[] {
  const out: PhoneFinding[] = [];
  const add = (key: PhoneCheckKey, status: PhoneFinding['status'], detail: string, fix?: PhoneFix) => out.push({ key, label: PHONE_CHECK_LABEL[key], status, detail, ...(fix ? { fix } : {}) });
  const ordered = PHONE_CHECK_KEYS.filter((k) => keys.includes(k));
  for (const key of ordered) {
    switch (key) {
      case 'volume': {
        if (s.ringVolume == null && s.mediaVolume == null) break;
        const silent = s.ringerMode === 'silent' || s.ringerMode === 'vibrate';
        const lowRing = s.ringVolume != null && s.ringVolume < PHONE_THRESHOLDS.volume;
        const lowMedia = s.mediaVolume != null && s.mediaVolume < PHONE_THRESHOLDS.volume;
        if (!silent && !lowRing && !lowMedia) { add(key, 'ok', s.ringVolume != null ? `鈴聲 ${pct(s.ringVolume)}，正常` : '正常'); break; }
        const detail = s.ringerMode === 'silent' ? '鈴聲是靜音' : s.ringerMode === 'vibrate' ? '鈴聲是震動，不會響' : lowRing ? `鈴聲只有 ${pct(s.ringVolume!)}` : `媒體音量只有 ${pct(s.mediaVolume!)}，影片和 LINE 通話聽不到`;
        const to = lowRing || silent ? normal.ringVolume : normal.mediaVolume;
        add(key, 'bad', detail, { kind: 'direct', button: `調回 ${pct(to)}`, action: { type: 'volume', ring: Math.max(s.ringVolume ?? 0, lowRing || silent ? normal.ringVolume : 0), media: Math.max(s.mediaVolume ?? 0, lowMedia ? normal.mediaVolume : 0), ...(silent ? { ringerMode: 'normal' as const } : {}), to } });
        break;
      }
      case 'dnd':
        if (s.dnd == null) break;
        if (!s.dnd) { add(key, 'ok', '關著，正常'); break; }
        add(key, 'bad', '開著，來電和通知不會響', needOrGuide({ type: 'dnd', on: false }, '關掉', s.canDnd, 'dnd', guide('dnd', '打開勿擾設定', '把「勿擾模式」的開關按成關閉'), opts));
        break;
      case 'bluetooth':
        if (s.audioOutput == null) break;
        if (s.audioOutput !== 'bluetooth') { add(key, 'ok', '聲音從手機出來，正常'); break; }
        add(key, 'warn', `聲音跑到「${s.audioDeviceName || '藍牙耳機'}」`, { kind: 'guide', guide: guide('bluetooth', '打開藍牙設定', `找到「${s.audioDeviceName || '藍牙耳機'}」，按一下中斷連線，或把藍牙關掉`) });
        break;
      case 'brightness': {
        if (s.brightness == null && s.autoBrightness == null) break;
        if (s.autoBrightness || (s.brightness ?? 1) >= PHONE_THRESHOLDS.brightness) { add(key, 'ok', s.autoBrightness ? '自動亮度，正常' : `${pct(s.brightness!)}，正常`); break; }
        const value = normal.brightness;
        add(key, 'bad', `只有 ${pct(s.brightness!)}，很暗`, needOrGuide({ type: 'brightness', value }, value === 'auto' ? '調回自動' : `調回 ${pct(value)}`, s.canWriteSettings, 'writeSettings', guide('display', '打開顯示設定', '打開「自動調整亮度」，或把「亮度」的橫條往右拉'), opts));
        break;
      }
      case 'fontScale': {
        if (s.fontScale == null || normal.fontScale == null) break;
        const diff = s.fontScale - normal.fontScale;
        if (Math.abs(diff) <= PHONE_THRESHOLDS.fontStep + 1e-9) { add(key, 'ok', '跟平常一樣'); break; }
        add(key, 'bad', diff < 0 ? '比平常小很多' : '比平常大很多', { kind: 'guide', guide: guide('font', '打開字型大小設定', `找到「字型大小」，把橫條拉回原本的位置（平常是 ${pct(normal.fontScale)}）`) });
        break;
      }
      case 'colors':
        if (s.grayscale == null && s.inversion == null) break;
        if (!s.grayscale && !s.inversion) { add(key, 'ok', '正常'); break; }
        add(key, 'bad', s.inversion ? '顏色反過來了（色彩反轉）' : '變成黑白（灰階）', { kind: 'guide', guide: guide('accessibility', '打開協助工具設定', `找到「${s.inversion ? '色彩反轉' : '灰階或色彩校正'}」，把開關關掉`) });
        break;
      case 'rotation':
        if (s.autoRotate == null) break;
        if (s.autoRotate === normal.autoRotate) { add(key, 'ok', s.autoRotate ? '開著，跟平常一樣' : '關著，正常'); break; }
        add(key, 'bad', s.autoRotate ? '開著，畫面會一直轉' : '關著，畫面不會跟著轉', needOrGuide({ type: 'rotation', on: normal.autoRotate }, normal.autoRotate ? '打開' : '關掉', s.canWriteSettings, 'writeSettings', guide('display', '打開顯示設定', `找到「自動旋轉螢幕」，把開關${normal.autoRotate ? '打開' : '關掉'}`), opts));
        break;
      case 'airplane':
        if (s.airplane == null) break;
        if (!s.airplane) { add(key, 'ok', '關著，正常'); break; }
        add(key, 'bad', '開著，電話和網路都不通', { kind: 'guide', guide: guide('internet', '打開設定關掉飛航模式', '找到「飛航模式」，按一下，讓開關變成灰色') });
        break;
      case 'network':
        if (s.online == null) break;
        if (s.online) { add(key, 'ok', s.wifi ? 'Wi‑Fi 已連上' : '行動網路已連上'); break; }
        if (s.airplane) { add(key, 'bad', '飛航模式關掉後就會恢復'); break; }
        add(key, 'bad', s.wifi === false && s.mobile === false ? 'Wi‑Fi 和行動數據都關著' : '連不上網路', { kind: 'guide', guide: guide('internet', '打開網路設定', '打開「Wi‑Fi」或「行動數據」的開關') });
        break;
      case 'battery':
        if (s.powerSave == null) break;
        if (!s.powerSave) { add(key, 'ok', '關著，正常'); break; }
        add(key, 'warn', '開著，LINE 可能收不到通知', { kind: 'guide', guide: guide('battery', '打開省電設定', '把「省電模式」關掉') });
        break;
      case 'torch':
        if (s.torch == null) break;
        if (!s.torch) { add(key, 'ok', '關著，正常'); break; }
        add(key, 'bad', '開著，很耗電', { kind: 'direct', action: { type: 'torch', on: false }, button: '關掉' });
        break;
      case 'keyboard': {
        if (!s.keyboardLocale && !s.keyboardId) break;
        const chinese = /^zh/i.test(s.keyboardLocale ?? '');
        if (chinese || !s.keyboardLocale) { add(key, 'ok', '可以打中文，正常'); break; }
        add(key, 'bad', `目前是「${s.keyboardLabel || '英文鍵盤'}」，不能打中文`, { kind: 'direct', action: { type: 'keyboard' }, button: '換回注音', guide: guide('keyboard', '打開輸入法設定', '在跳出來的清單選「注音」或「中文」') });
        break;
      }
      case 'location':
        if (s.location == null) break;
        if (s.location) { add(key, 'ok', '開著，正常'); break; }
        add(key, 'warn', '關著，地圖找不到你在哪', { kind: 'guide', guide: guide('location', '打開定位設定', '打開「使用位置資訊」的開關') });
        break;
      case 'storage':
        if (s.freeBytes == null) break;
        if (s.freeBytes >= PHONE_THRESHOLDS.freeBytes) { add(key, 'ok', `還有 ${gb(s.freeBytes)}，正常`); break; }
        add(key, 'bad', `只剩 ${s.freeBytes >= 1024 ** 3 ? gb(s.freeBytes) : `${Math.max(0, Math.round(s.freeBytes / 1024 ** 2))} MB`}，可能不能拍照`, { kind: 'guide', guide: guide('storage', '打開儲存空間', '看看哪些東西占空間，刪掉不要的影片或照片') });
        break;
    }
  }
  return out;
}

const gb = (b: number) => `${Math.round((b / 1024 ** 3) * 10) / 10} GB`;

/** 卡片上的一句總結 */
export function phoneCheckSummary(findings: readonly PhoneFinding[]): string {
  if (!findings.length) return '這支手機讀不到這幾項設定。';
  const bad = findings.filter((f) => f.status !== 'ok');
  if (!bad.length) return `檢查了 ${findings.length} 項，都正常。`;
  const direct = bad.filter((f) => f.fix?.kind === 'direct');
  if (direct.length === bad.length) return `找到 ${bad.length} 個問題，按一下就能調回來。`;
  if (!direct.length) return `找到 ${bad.length} 個問題，要到手機設定改，跟著下面的步驟做。`;
  return `找到 ${bad.length} 個問題：${direct.length} 個按一下就能調回來，其他的跟著步驟做。`;
}

/** 調整前的狀態 → 復原用的動作（輸入法選單沒有復原） */
export function undoAction(a: PhoneAction, before: PhoneState): PhoneAction | null {
  switch (a.type) {
    case 'volume': return before.ringVolume == null && before.mediaVolume == null ? null : { type: 'volume', ring: before.ringVolume ?? a.ring, media: before.mediaVolume ?? a.media, ...(a.ringerMode && before.ringerMode ? { ringerMode: before.ringerMode } : {}), to: before.ringVolume ?? a.to };
    case 'dnd': return before.dnd == null ? null : { type: 'dnd', on: before.dnd };
    case 'brightness': return before.autoBrightness ? { type: 'brightness', value: 'auto' } : before.brightness != null ? { type: 'brightness', value: before.brightness } : null;
    case 'rotation': return before.autoRotate == null ? null : { type: 'rotation', on: before.autoRotate };
    case 'torch': return before.torch == null ? null : { type: 'torch', on: before.torch };
    case 'keyboard': return null;
  }
}

/** 提示列（完成式）：「已調回音量 70%、關掉勿擾」 */
export function phoneFixToast(actions: readonly PhoneAction[]): string {
  const parts = actions.flatMap((a): string[] => {
    switch (a.type) {
      case 'volume': return [`調回音量 ${pct(a.to)}`];
      case 'dnd': return [a.on ? '打開勿擾' : '關掉勿擾'];
      case 'brightness': return [a.value === 'auto' ? '調回自動亮度' : `調回亮度 ${pct(a.value)}`];
      case 'rotation': return [a.on ? '打開自動旋轉' : '關掉自動旋轉'];
      case 'torch': return [a.on ? '打開手電筒' : '關掉手電筒'];
      case 'keyboard': return [];
    }
  });
  return parts.length ? `已${parts.join('、')}` : '';
}

/** 特殊權限的說明（第一次按「調回」時先說明，再開系統的權限頁） */
export const PHONE_PERMISSION_TEXT: Record<PhonePermission, { title: string; body: string; button: string }> = {
  writeSettings: { title: '要先允許「修改系統設定」', body: '允許後，來人才能幫你調回亮度和自動旋轉。只會在你按「調回」時改，不會自己改。按下面的按鈕，在設定頁把「允許修改系統設定」打開，再回到來人。', button: '前往允許' },
  dnd: { title: '要先允許「勿擾權限」', body: '允許後，來人才能幫你關掉勿擾模式。只會在你按「關掉」時改。按下面的按鈕，在清單找到「來人啊」並打開，再回到來人。', button: '前往允許' },
};
