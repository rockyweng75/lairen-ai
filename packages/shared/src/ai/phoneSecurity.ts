/**
 * #292 可疑權限健檢（意圖 phone_security）：找出拿了無障礙、裝置管理員等危險權限的陌生 App。
 * 一律在手機上處理：讀到的 App 與「我認得」清單不送線上模型、不同步、不寫變更紀錄、不進診斷日誌。
 * 這不是完整的防毒：只看得到拿了這幾種權限的 App。這裡只放判斷句子與分級的純函式。
 */

// 「手機怪怪的」是 #289 手機健檢（不含這個檢查）；「打開安全設定」開來人的安全設定頁
const SECURITY_RULES = [
  // 「食物中毒」「流感病毒」「被偷看日記」不算：中毒、病毒要跟手機或 App 有關
  /(手機|電話).{0,6}(被|有沒有被|是不是被|會不會被)(監控|監視|監聽|入侵|駭|植入)|^(我)?(有沒有|是不是|會不會)?被(監控|監視|監聽|駭)(了)?(嗎|\?|？)?$/,
  /(手機|電話|App|app|程式|軟體).{0,6}(中毒|病毒)|^(是不是|有沒有|會不會)?中(了)?(病)?毒了?(嗎|\?|？)?$|木馬|惡意(程式|軟體|App|app)|間諜(軟體|程式|App|app)|後門程式/,
  /(檢查|看看|健檢).{0,4}(手機)?.{0,2}(安全|資安)|手機(的)?(安全|資安)(檢查|健檢)?(嗎|\?|？)?$|資安健檢/,
  /(奇怪|可疑|陌生|來路不明|不明)的?(App|app|應用程式|程式|軟體)/,
  /(有人|被人)(在)?(偷看|監控|監視|控制)(我的)?手機|手機(被)?(遠端)?控制|被詐騙.{0,4}(裝|安裝)/,
];
const SECURITY_NOT = /安全設定|安全等級|App\s*鎖|家庭安全規則/;

/** 一句話是不是在問手機安全（木馬、監控、可疑 App） */
export function phoneSecurityRule(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  if (SECURITY_NOT.test(t)) return false;
  return SECURITY_RULES.some((re) => re.test(t));
}

// ── 狀態 ──

export type InstallSource = 'play' | 'store' | 'unknown' | 'system';
export const INSTALL_SOURCE_LABEL: Record<InstallSource, string> = { play: 'Play 商店', store: '其他商店', unknown: '不明來源', system: '手機內建' };

/** 原生模組讀到的一個 App */
export interface SecurityApp {
  pkg: string;
  label: string;
  /** 安裝它的 App（Play 商店 com.android.vending）；null＝讀不到或直接裝 APK */
  installer: string | null;
  /** 手機內建（系統 App 或更新過的系統 App） */
  system: boolean;
  /** 第一次安裝時間（ms） */
  installedAt?: number | null;
  /** 簽章憑證 SHA-256（十六進位） */
  cert?: string | null;
}

export interface SecurityState {
  accessibility?: SecurityApp[];
  admins?: SecurityApp[];
  sms?: SecurityApp | null;
  dialer?: SecurityApp | null;
  adb?: boolean;
  devOptions?: boolean;
  /** 通知存取：新版 Android 不一定讀得到，讀不到時不給 */
  notification?: SecurityApp[];
}

/** 「我認得」：套件名稱＋簽章（App 換了簽章時重新提醒） */
export interface KnownApp { pkg: string; cert: string | null; label: string }

const STORES = new Set([
  'com.sec.android.app.samsungapps', 'com.huawei.appmarket', 'com.xiaomi.market', 'com.xiaomi.mipicks', 'com.heytap.market',
  'com.oppo.market', 'com.bbk.appstore', 'com.vivo.appstore', 'com.amazon.venezia', 'com.asus.appmarket', 'com.htc.appstore',
]);
/** 手機內建、預設就算認得的服務（多半已是系統 App；從 Play 更新後也一樣） */
const TRUSTED = new Set([
  'com.google.android.marvin.talkback', 'com.google.android.gms', 'com.google.android.apps.accessibility.voiceaccess',
  'com.google.android.apps.messaging', 'com.google.android.dialer', 'com.samsung.android.messaging', 'com.samsung.android.dialer',
  'com.samsung.accessibility', 'com.samsung.android.app.talkback', 'com.android.mms', 'com.android.dialer', 'com.android.messaging',
]);

/** 安裝來源分類（直接裝 APK、瀏覽器、通訊軟體都算不明來源） */
export function installSource(app: Pick<SecurityApp, 'installer' | 'system' | 'pkg'>): InstallSource {
  if (app.system || TRUSTED.has(app.pkg)) return 'system';
  if (app.installer === 'com.android.vending') return 'play';
  if (app.installer && STORES.has(app.installer)) return 'store';
  return 'unknown';
}

// ── 分級 ──

export type SecurityKind = 'accessibility' | 'admin' | 'sms' | 'dialer' | 'notification' | 'developer';
export const SECURITY_KIND_LABEL: Record<SecurityKind, string> = {
  accessibility: '無障礙服務', admin: '裝置管理員', sms: '預設簡訊 App', dialer: '預設電話 App', notification: '通知存取', developer: 'USB 偵錯',
};
const WHY: Record<SecurityKind, string> = {
  accessibility: '能看到畫面上的字、幫你按按鈕，銀行木馬最常用',
  admin: '讓 App 很難移除',
  sms: '能收到銀行的簡訊驗證碼',
  dialer: '能攔截或轉接電話',
  notification: '能讀到 LINE、簡訊的內容',
  developer: '詐騙集團常叫人打開，讓電腦能控制手機',
};

export type SecurityLevel = 'high' | 'warn';
export interface SecurityFinding {
  key: string;
  kind: SecurityKind;
  level: SecurityLevel;
  title: string;
  detail: string;
  app?: SecurityApp;
  source?: InstallSource;
  /** 認得過但簽章變了（可能被冒名） */
  certChanged?: boolean;
}

export interface SecurityReport {
  findings: SecurityFinding[];
  /** 檢查過、沒有問題的項目（給「這些都正常」一行） */
  clean: string[];
  /** 讀不到、只能引導的項目 */
  unread: SecurityKind[];
}

const knownState = (app: SecurityApp, known: readonly KnownApp[]): 'known' | 'changed' | 'unknown' => {
  const k = known.find((x) => x.pkg === app.pkg);
  if (!k) return 'unknown';
  if (k.cert && app.cert && k.cert !== app.cert) return 'changed';
  return 'known';
};

const fmtDate = (ms?: number | null) => {
  if (!ms) return null;
  const d = new Date(ms + 8 * 3600_000); // 台灣時間
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()} 安裝`;
};

/**
 * 分級：不明來源＋（無障礙、裝置管理員、通知存取、預設簡訊／電話）＝高風險；Play 或其他商店裝的陌生 App＝注意；
 * 「我認得」與手機內建的不提醒；認得過但簽章變了一律重新提醒（高風險）。USB 偵錯開著＝注意。
 */
export function assessSecurity(state: SecurityState, known: readonly KnownApp[]): SecurityReport {
  const findings: SecurityFinding[] = [];
  const clean: string[] = [];
  const unread: SecurityKind[] = [];
  const check = (kind: SecurityKind, apps: Array<SecurityApp | null | undefined> | undefined) => {
    if (apps === undefined) { unread.push(kind); return; }
    const before = findings.length;
    for (const app of apps) {
      if (!app) continue;
      const source = installSource(app);
      if (source === 'system') continue;
      const k = knownState(app, known);
      if (k === 'known') continue;
      const level: SecurityLevel = k === 'changed' || source === 'unknown' ? 'high' : 'warn';
      const parts = [INSTALL_SOURCE_LABEL[source], fmtDate(app.installedAt)].filter(Boolean).join('・');
      findings.push({
        key: `${kind}:${app.pkg}`, kind, level, app, source, certChanged: k === 'changed' || undefined,
        title: `「${app.label}」${kind === 'sms' || kind === 'dialer' ? `是${SECURITY_KIND_LABEL[kind]}` : `開了${SECURITY_KIND_LABEL[kind]}`}`,
        detail: `${k === 'changed' ? '這個 App 的簽章和你認得的時候不一樣，可能被冒名。' : ''}${WHY[kind]}。${parts}`,
      });
    }
    if (findings.length === before) clean.push(SECURITY_KIND_LABEL[kind]);
  };
  check('accessibility', state.accessibility);
  check('admin', state.admins);
  check('sms', state.sms === undefined ? undefined : [state.sms]);
  check('dialer', state.dialer === undefined ? undefined : [state.dialer]);
  check('notification', state.notification);
  if (state.adb === undefined) unread.push('developer');
  else if (state.adb) findings.push({ key: 'developer', kind: 'developer', level: 'warn', title: 'USB 偵錯開著', detail: `${WHY.developer}。如果不是你自己打開的，請關掉。` });
  else clean.push(SECURITY_KIND_LABEL.developer);
  findings.sort((a, b) => Number(b.level === 'high') - Number(a.level === 'high'));
  return { findings, clean, unread };
}

export function securitySummary(r: SecurityReport): string {
  const high = r.findings.filter((f) => f.level === 'high').length;
  if (high) return `有 ${high} 個要注意的 App，建議馬上處理`;
  if (r.findings.length) return `有 ${r.findings.length} 個項目請確認是不是你裝的`;
  return '沒有看到可疑的 App';
}

/** 怎麼移除（開應用程式資訊頁＋步驟） */
export function removeSteps(kind: SecurityKind): string[] {
  const first = kind === 'accessibility' ? '先到手機「設定 → 無障礙」，把它關掉'
    : kind === 'admin' ? '先到手機「設定 → 安全性 → 裝置管理員」（或「其他安全性設定」），把它取消'
    : kind === 'sms' ? '先到手機「設定 → 應用程式 → 預設應用程式 → 簡訊」，改回手機內建的訊息'
    : kind === 'dialer' ? '先到手機「設定 → 應用程式 → 預設應用程式 → 電話」，改回手機內建的電話'
    : kind === 'notification' ? '先到手機「設定 → 通知 → 通知存取」（或「裝置與 App 通知」），把它關掉'
    : '';
  return [first, '按下面的大按鈕，打開這個 App 的「應用程式資訊」', '按「解除安裝」', '回到來人，再檢查一次'].filter(Boolean);
}
export const DEVELOPER_STEPS = ['按下面的大按鈕，打開「開發人員選項」', '把「USB 偵錯」關掉（也可以把最上面的開關整個關掉）', '回到來人，再檢查一次'];

/** 一般 App 讀不到的權限：引導到系統畫面自己看 */
export type SecurityGuideKey = 'overlay' | 'unknownSources' | 'privacy';
export interface SecurityGuide { key: SecurityGuideKey; title: string; why: string; steps: string[] }
export const SECURITY_GUIDES: SecurityGuide[] = [
  { key: 'overlay', title: '顯示在其他 App 上層', why: '可以蓋住銀行 App 的畫面騙你輸入密碼', steps: ['按「去看看」打開清單', '把不認得、又開著的 App 關掉'] },
  { key: 'unknownSources', title: '安裝不明應用程式', why: '可以偷偷再安裝別的 App', steps: ['按「去看看」打開清單', '除了 Play 商店，其他開著的都可以關掉'] },
  { key: 'privacy', title: '相機、麥克風、位置', why: '可以偷拍、偷聽、知道你在哪', steps: ['按「去看看」打開隱私權設定', '點「權限管理員」，依序看相機、麥克風、位置', '不認得的 App 改成「不允許」'] },
];

export const SECURITY_LIMIT_NOTE = '這不是完整的防毒，只看得到拿了上面這幾種權限的 App。覺得被詐騙，請撥 165 反詐騙專線。';

/** 我認得：加入或更新（同一個套件只留一筆） */
export function addKnown(list: readonly KnownApp[], app: SecurityApp): KnownApp[] {
  return [...list.filter((k) => k.pkg !== app.pkg), { pkg: app.pkg, cert: app.cert ?? null, label: app.label }];
}
export function removeKnown(list: readonly KnownApp[], pkg: string): KnownApp[] {
  return list.filter((k) => k.pkg !== pkg);
}
/** 存檔前驗證（壞資料丟掉） */
export function normalizeKnown(raw: unknown): KnownApp[] {
  if (!Array.isArray(raw)) return [];
  const out: KnownApp[] = [];
  for (const x of raw as Array<Partial<KnownApp>>) {
    if (!x || typeof x.pkg !== 'string' || !/^[\w.]{3,200}$/.test(x.pkg)) continue;
    if (out.some((k) => k.pkg === x.pkg)) continue;
    out.push({ pkg: x.pkg, cert: typeof x.cert === 'string' && /^[0-9a-f]{16,128}$/i.test(x.cert) ? x.cert.toLowerCase() : null, label: typeof x.label === 'string' ? x.label.slice(0, 80) : x.pkg });
  }
  return out.slice(0, 200);
}
