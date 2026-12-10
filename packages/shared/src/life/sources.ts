/**
 * 生活資訊（#46、#49）資料來源設定：正式網址、限制、快取 TTL、每台裝置每日預算。
 * 原則：免費、免申請、手機直連（不經開發者伺服器）；需要金鑰的列為選用 BYOK（只存在裝置 life.keys）。
 *
 * 查詢日期：2026-11-19。雲端開發環境的出站代理擋掉這些網域，網址與限制來自官方文件頁，
 * 2026-11-20 實際連線驗證：天氣、空品、發票、日曆、停班課可用；油價日期格式為 1151116；TDX 需金鑰；食品回收匯出為 ZIP。
 */

export const LIFE_CHECKED_AT = '2026-11-19';

export type LifeSourceId =
  | 'weather' | 'airQuality' | 'cwaAlert'
  | 'tdxTimetable' | 'tdxBus' | 'tdxToken'
  | 'oil' | 'oilHistory'
  | 'invoice' | 'calendar' | 'recall' | 'suspension';

export interface LifeSource {
  id: LifeSourceId;
  name: string;
  /** 資料提供者（設定頁「資料來源與授權」） */
  provider: string;
  /** 正式網址或端點模板 */
  endpoint: string;
  /** 授權與使用條款 */
  license: string;
  /** 出處（官方說明頁） */
  docs: string[];
  /** 官方公告的限制（原文摘要） */
  limits: string;
  /** 每台裝置每日請求預算（依官方限制留安全餘量） */
  dailyBudget: number;
  /** 需要使用者自備金鑰（BYOK）才會呼叫 */
  byok: boolean;
  /** 單次請求逾時（ms）；沒填用 LIFE_FETCH_TIMEOUT_MS（#87：大檔可覆寫） */
  timeoutMs?: number;
  // ── #100 資料來源標示（服務條款第 10 條）：畫面一律從這裡讀 ──
  /** 卡片「資料來源：○○」顯示的簡稱 */
  attribution: string;
  /** 授權要求的標示文字（Open-Meteo 的 CC BY、Copernicus CAMS；{year} 換成資料年份）；有就顯示並可點開 attributionUrl */
  attributionText?: string;
  attributionUrl?: string;
  /** 授權名稱與條款網址（沒有正式條款網址時 null） */
  licenseName: string;
  licenseUrl: string | null;
  /** 最後查證授權與限制的日期 */
  checkedAt: string;
  /** App 怎麼處理這份資料（開放原始碼授權畫面列出） */
  processing: string;
  /** 隱私權政策 §3.2「連線對象」裡的名稱（測試確認兩邊一致） */
  privacyName: string;
  /** 目前會連線；false＝暫停抓取（只讀舊快取） */
  active: boolean;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 快取 TTL（依資料更新頻率；TTL 內一律用快取，不重送） */
export const LIFE_TTL = {
  /** 鄉鎮預報：Open-Meteo 東亞模型每 3 小時更新，每地點每小時最多 1 次 */
  weather: HOUR,
  airQuality: HOUR,
  cwaAlert: 30 * MIN,
  /** 台鐵／高鐵當日時刻表：一天一次 */
  timetable: DAY,
  /** 站牌與路線基本資料：30 天 */
  stations: 30 * DAY,
  busEta: 30_000,
  /** 油價：有自己的時程（oilFetchDue），這裡只是保底 */
  oil: 7 * DAY,
  invoice: 62 * DAY,
  calendar: 366 * DAY,
  recall: DAY,
  /** 停班課：有公告 30 分鐘、沒公告 6 小時（suspensionInterval） */
  suspensionActive: 30 * MIN,
  suspensionIdle: 6 * HOUR,
} as const;

/** 手動下拉更新的最短間隔 */
export const LIFE_MANUAL_MIN_MS = 60_000;
/** 用到每日預算的這個比例就停止自動更新，只允許手動 */
export const LIFE_AUTO_STOP_RATIO = 0.8;
/** 連續失敗幾次就暫停該來源 */
export const LIFE_FAIL_PAUSE_AFTER = 3;
export const LIFE_FAIL_PAUSE_MS = 15 * MIN;
/** 指數退避起點與上限（沒有 Retry-After 時） */
export const LIFE_BACKOFF_BASE_MS = 30_000;
export const LIFE_BACKOFF_MAX_MS = 15 * MIN;
/** #87：單次請求逾時（含下載內容）；逾時算一次失敗，走既有退避 */
export const LIFE_FETCH_TIMEOUT_MS = 10_000;
/** #87：同時送出的生活資訊請求上限（其他排隊），避免手機網路壅塞 */
export const LIFE_MAX_CONCURRENT = 3;
/** #87：回到前景觸發自動更新的去抖動（距離上次自動更新不到 30 秒就不再觸發） */
export const LIFE_FOREGROUND_DEBOUNCE_MS = 30_000;
/** 公車到站輪詢間隔（只在畫面開著且前景） */
export const BUS_POLL_MS = 30_000;

export const LIFE_SOURCES: Record<LifeSourceId, LifeSource> = {
  weather: {
    id: 'weather', name: '天氣預報', provider: 'Open-Meteo',
    endpoint: 'https://api.open-meteo.com/v1/forecast',
    license: 'CC BY 4.0；免費方案限非商業使用（Weather data by Open-Meteo.com）',
    docs: ['https://open-meteo.com/en/terms', 'https://open-meteo.com/en/licence', 'https://open-meteo.com/en/docs'],
    limits: '免金鑰；每日少於 10,000 次、每小時 5,000 次、每分鐘 600 次（以 IP 計）',
    // 每地點每小時 1 次，3 個地點 × 24 小時 = 72，遠低於官方限制
    dailyBudget: 80, byok: false,
    attribution: 'Open-Meteo', attributionText: 'Weather data by Open-Meteo.com', attributionUrl: 'https://open-meteo.com/', licenseName: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', checkedAt: LIFE_CHECKED_AT, processing: '換算成今天、逐 3 小時與一週預報，並依降雨、溫度、強風門檻產生提醒', privacyName: 'Open-Meteo', active: true,
  },
  airQuality: {
    id: 'airQuality', name: '空氣品質', provider: 'Open-Meteo（CAMS 全球模型）',
    endpoint: 'https://air-quality-api.open-meteo.com/v1/air-quality',
    license: 'CC BY 4.0；CAMS 資料（Copernicus），免費方案限非商業使用',
    docs: ['https://open-meteo.com/en/docs/air-quality-api'],
    limits: '同 Open-Meteo（與天氣共用每日 10,000 次）；台灣解析度約 45 公里、每 3 小時一筆，屬模型推估',
    dailyBudget: 80, byok: false,
    attribution: 'Open-Meteo（CAMS）', attributionText: 'Generated using Copernicus Atmosphere Monitoring Service Information {year}', attributionUrl: 'https://atmosphere.copernicus.eu/', licenseName: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', checkedAt: LIFE_CHECKED_AT, processing: '換算成目前空品指數，標示為模型推估', privacyName: 'Open-Meteo', active: true,
  },
  cwaAlert: {
    id: 'cwaAlert', name: '天氣特報（選用）', provider: '中央氣象署開放資料平臺',
    endpoint: 'https://opendata.cwa.gov.tw/api/v1/rest/datastore/W-C0033-001',
    license: '政府資料開放授權條款第 1 版；需註冊會員取得授權碼',
    docs: ['https://opendata.cwa.gov.tw/'],
    limits: '需授權碼（BYOK）；沒填時改用 Open-Meteo 雨量／陣風門檻提醒',
    dailyBudget: 48, byok: true,
    attribution: '中央氣象署', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '只留下你設定地點所在縣市的特報', privacyName: '中央氣象署開放資料平臺', active: true,
  },
  tdxTimetable: {
    id: 'tdxTimetable', name: '台鐵／高鐵時刻表', provider: '交通部 TDX 運輸資料流通服務',
    endpoint: 'https://tdx.transportdata.tw/api/basic',
    license: '政府資料開放授權條款第 1 版',
    docs: ['https://motc-ptx.gitbook.io/tdx-xin-shou-zhi-yin/api-shi-yong-shuo-ming/zi-liao-shi-yong-chang-jian-wen-ti'],
    // 官方原文：「若尚未加入會員，將有50次/日的取用限制」「每個呼叫來源IP每秒最多50次 (不分API金鑰)」；
    // 每日 50 次原文未寫明以 IP 計（第三方說明為以 IP 計），同一個家用網路的家人可能共用，保守設 20
    // 2026-11-20 實測：不帶權杖回 401「Valid API Key Required」，改為需要會員金鑰（與公車共用 Client ID／Secret）
    limits: '需會員 Client ID／Secret（不帶權杖會回 401）；每個來源 IP 每秒 50 次',
    dailyBudget: 20, byok: true,
    attribution: '交通部 TDX', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '只列出你設定車站的下一班車', privacyName: '交通部 TDX', active: true,
  },
  tdxBus: {
    id: 'tdxBus', name: '公車即時到站（選用）', provider: '交通部 TDX 運輸資料流通服務',
    endpoint: 'https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival',
    license: '政府資料開放授權條款第 1 版；需註冊會員取得 Client ID／Secret',
    docs: ['https://motc-ptx.gitbook.io/tdx-xin-shou-zhi-yin/api-shi-yong-shuo-ming/zi-liao-shi-yong-chang-jian-wen-ti', 'https://github.com/tdxmotc/SampleCode'],
    limits: '會員權杖：每個來源 IP 每秒 50 次；權杖 expires_in 86400 秒',
    // 畫面開著每 30 秒 1 次 → 每小時 120 次；每天最多開 2 小時
    dailyBudget: 300, byok: true,
    attribution: '交通部 TDX', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '只顯示你設定站牌的到站時間，不保存', privacyName: '交通部 TDX', active: true,
  },
  tdxToken: {
    id: 'tdxToken', name: 'TDX 存取權杖', provider: '交通部 TDX',
    endpoint: 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token',
    license: '—',
    docs: ['https://github.com/tdxmotc/SampleCode'],
    limits: '權杖端點每個 IP 每分鐘 20 次；權杖效期 86400 秒（快取到過期前，401 才重新換）',
    dailyBudget: 5, byok: true,
    attribution: '交通部 TDX', licenseName: '—', licenseUrl: null, checkedAt: LIFE_CHECKED_AT, processing: '只用來換取存取權杖', privacyName: '交通部 TDX', active: true,
  },
  oil: {
    id: 'oil', name: '油價', provider: '台灣中油（政府資料開放平臺 6339「中油主產品牌價」）',
    endpoint: 'https://vipmbr.cpc.com.tw/opendata/sixtypeoillistprice',
    license: '政府資料開放授權條款第 1 版；免申請',
    docs: ['https://data.gov.tw/dataset/6339', 'https://vipmbr.cpc.com.tw/openData/swagger/index.html'],
    limits: '資料集更新頻率每 7 天；週日中午公布下週調幅、週一 0 時生效。每週最多 2 次（週日 12:30 後一次，沒抓到週一補抓）',
    dailyBudget: 2, byok: false,
    attribution: '台灣中油', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '計算漲跌與加油建議，保存最近牌價', privacyName: '台灣中油', active: true,
  },
  oilHistory: {
    id: 'oilHistory', name: '油價歷史（補齊漲跌）', provider: '台灣中油 ListPriceWebService',
    endpoint: 'https://vipmbr.cpc.com.tw/CPCSTN/ListPriceWebService.asmx/getCPCMainProdListPrice_Historical',
    license: '政府資料開放授權條款第 1 版；免申請',
    docs: ['https://vipmbr.cpc.com.tw/CPCSTN/ListPriceWebService.asmx', 'https://data.gov.tw/dataset/6339'],
    limits: '每種油品約 280 KB；只在手機上的歷史不足兩週時補抓一次（四種油品各 1 次）',
    // 自動更新只能用到預算的 80%：設 5 才夠四種油品各 1 次
    dailyBudget: 5, byok: false,
    attribution: '台灣中油', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '補齊歷史牌價以計算漲跌', privacyName: '台灣中油', active: true,
  },
  invoice: {
    id: 'invoice', name: '發票中獎號碼', provider: '財政部稅務入口網',
    endpoint: 'https://invoice.etax.nat.gov.tw/invoice.xml',
    license: '政府網站公開資訊；免申請（電子發票平台 API 需 AppID，不使用）',
    docs: ['https://www.etax.nat.gov.tw/etwmain/site/rss', 'https://www.etax.nat.gov.tw/etwmain/etw183w'],
    limits: '單數月 25 日開獎；每兩個月最多 2 次（開獎日 13:30 後一次，沒抓到隔天補抓）',
    dailyBudget: 2, byok: false,
    attribution: '財政部', licenseName: '政府網站公開資訊', licenseUrl: null, checkedAt: LIFE_CHECKED_AT, processing: '在手機上和你的發票對獎', privacyName: '財政部稅務入口網', active: true,
  },
  calendar: {
    id: 'calendar', name: '辦公日曆（國定假日、補班）', provider: '行政院人事行政總處（政府資料開放平臺 14718）',
    endpoint: 'https://data.gov.tw/api/v2/rest/dataset/14718',
    license: '政府資料開放授權條款第 1 版；免申請',
    docs: ['https://data.gov.tw/dataset/14718'],
    limits: '一年抓一次（資料集詮釋資料 1 次＋當年度 CSV 1 次），新年度公布後補抓',
    dailyBudget: 4, byok: false,
    // 詮釋資料＋整年 CSV，資料集網站回應較慢
    timeoutMs: 20_000,
    attribution: '人事行政總處', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '標出國定假日、補班與連假', privacyName: '政府資料開放平臺', active: true,
  },
  recall: {
    id: 'recall', name: '食品回收警訊', provider: '衛生福利部食品藥物管理署開放資料',
    endpoint: 'https://data.fda.gov.tw/data/opendata/export/62/json',
    license: '政府資料開放授權條款第 1 版；免申請',
    docs: ['https://data.fda.gov.tw/', 'https://www.fda.gov.tw/TC/csmLight.aspx?pn=13'],
    limits: '每日巡查更新；每天最多抓 1 次',
    dailyBudget: 1, byok: false,
    attribution: '食藥署', licenseName: '政府資料開放授權條款第 1 版', licenseUrl: 'https://data.gov.tw/license', checkedAt: LIFE_CHECKED_AT, processing: '在手機上比對家裡物品名稱（目前暫停抓取）', privacyName: '食品藥物管理署', active: false,
  },
  suspension: {
    id: 'suspension', name: '停班停課', provider: '行政院人事行政總處',
    endpoint: 'https://www.dgpa.gov.tw/typh/daily/nds.html',
    license: '政府網站公開資訊；免申請',
    docs: ['https://www.dgpa.gov.tw/typh/daily/nds.html', 'https://data.gov.tw/dataset/20457'],
    limits: '只有網頁公告（資料集 20457 只有年度彙整）；有公告每 30 分鐘、沒公告每 6 小時最多 1 次，只在開 App 時',
    dailyBudget: 48, byok: false,
    attribution: '人事行政總處', licenseName: '政府網站公開資訊', licenseUrl: null, checkedAt: LIFE_CHECKED_AT, processing: '從公告網頁擷取各縣市停班停課狀態', privacyName: '行政院人事行政總處', active: true,
  },
};

/** 卡片底部的來源列：「資料來源：A、B・HH:mm 更新」（at 為取得時間 ms；note 取代時間，例如油價生效日） */
export function sourceCredit(ids: readonly LifeSourceId[], at?: number | null, note?: string): string {
  const names = [...new Set(ids.map((id) => LIFE_SOURCES[id].attribution))].join('、');
  const when = note ?? (at ? `${new Date(at + 8 * HOUR).toISOString().slice(11, 16)} 更新` : '');
  return `資料來源：${names}${when ? `・${when}` : ''}`;
}
/** 需要另外顯示授權標示的來源（Open-Meteo 的 CC BY、空品的 Copernicus CAMS）；{year} 換成資料年份（台北時間），重複的只列一次 */
export function sourceAttributions(ids: readonly LifeSourceId[], at?: number | null): Array<{ text: string; url: string }> {
  const year = new Date((at ?? Date.now()) + 8 * HOUR).getUTCFullYear();
  const out: Array<{ text: string; url: string }> = [];
  for (const s of ids.map((id) => LIFE_SOURCES[id])) {
    if (!s.attributionText || !s.attributionUrl) continue;
    const text = s.attributionText.replace('{year}', String(year));
    if (!out.some((x) => x.text === text)) out.push({ text, url: s.attributionUrl });
  }
  return out;
}

/** 停水停電：台水、北水處、台電目前查不到可確認的免申請結構化資料（2026-11-19），本版不實作 */
export const LIFE_UNSUPPORTED = [
  { name: '食品回收警訊', reason: '食藥署資料集的 JSON 匯出實際是 12 MB 以上的壓縮檔，暫停抓取（2026-11-20）' },
  { name: '停水公告', reason: '台水、北水處查不到可確認免申請的開放資料端點' },
  { name: '計畫停電', reason: '台電查不到可確認免申請的計畫停電開放資料端點' },
] as const;
