/**
 * 生活資訊（#46）資料來源設定：正式網址、限制、快取 TTL、每台裝置每日預算。
 * 原則：免費、免申請、手機直連（不經開發者伺服器）；需要金鑰的列為選用 BYOK（只存在裝置 life.keys）。
 *
 * 查詢日期：2026-11-19。雲端開發環境的出站代理擋掉這些網域，網址與限制來自官方文件頁，
 * 尚未實際連線（PR 列為「需實機驗證連線」）；格式解析以文件與公開樣本撰寫單元測試。
 */

export const LIFE_CHECKED_AT = '2026-11-19';

export type LifeSourceId =
  | 'weather' | 'airQuality' | 'cwaAlert'
  | 'tdxTimetable' | 'tdxBus' | 'tdxToken'
  | 'oil';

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
  },
  airQuality: {
    id: 'airQuality', name: '空氣品質', provider: 'Open-Meteo（CAMS 全球模型）',
    endpoint: 'https://air-quality-api.open-meteo.com/v1/air-quality',
    license: 'CC BY 4.0；CAMS 資料（Copernicus），免費方案限非商業使用',
    docs: ['https://open-meteo.com/en/docs/air-quality-api'],
    limits: '同 Open-Meteo（與天氣共用每日 10,000 次）；台灣解析度約 45 公里、每 3 小時一筆，屬模型推估',
    dailyBudget: 80, byok: false,
  },
  cwaAlert: {
    id: 'cwaAlert', name: '天氣特報（選用）', provider: '中央氣象署開放資料平臺',
    endpoint: 'https://opendata.cwa.gov.tw/api/v1/rest/datastore/W-C0033-001',
    license: '政府資料開放授權條款第 1 版；需註冊會員取得授權碼',
    docs: ['https://opendata.cwa.gov.tw/'],
    limits: '需授權碼（BYOK）；沒填時改用 Open-Meteo 雨量／陣風門檻提醒',
    dailyBudget: 48, byok: true,
  },
  tdxTimetable: {
    id: 'tdxTimetable', name: '台鐵／高鐵時刻表', provider: '交通部 TDX 運輸資料流通服務',
    endpoint: 'https://tdx.transportdata.tw/api/basic',
    license: '政府資料開放授權條款第 1 版',
    docs: ['https://motc-ptx.gitbook.io/tdx-xin-shou-zhi-yin/api-shi-yong-shuo-ming/zi-liao-shi-yong-chang-jian-wen-ti'],
    // 官方原文：「若尚未加入會員，將有50次/日的取用限制」「每個呼叫來源IP每秒最多50次 (不分API金鑰)」；
    // 每日 50 次原文未寫明以 IP 計（第三方說明為以 IP 計），同一個家用網路的家人可能共用，保守設 20
    limits: '非會員（不帶權杖）每日 50 次；每個來源 IP 每秒 50 次',
    dailyBudget: 20, byok: false,
  },
  tdxBus: {
    id: 'tdxBus', name: '公車即時到站（選用）', provider: '交通部 TDX 運輸資料流通服務',
    endpoint: 'https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival',
    license: '政府資料開放授權條款第 1 版；需註冊會員取得 Client ID／Secret',
    docs: ['https://motc-ptx.gitbook.io/tdx-xin-shou-zhi-yin/api-shi-yong-shuo-ming/zi-liao-shi-yong-chang-jian-wen-ti', 'https://github.com/tdxmotc/SampleCode'],
    limits: '會員權杖：每個來源 IP 每秒 50 次；權杖 expires_in 86400 秒',
    // 畫面開著每 30 秒 1 次 → 每小時 120 次；每天最多開 2 小時
    dailyBudget: 300, byok: true,
  },
  tdxToken: {
    id: 'tdxToken', name: 'TDX 存取權杖', provider: '交通部 TDX',
    endpoint: 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token',
    license: '—',
    docs: ['https://github.com/tdxmotc/SampleCode'],
    limits: '權杖端點每個 IP 每分鐘 20 次；權杖效期 86400 秒（快取到過期前，401 才重新換）',
    dailyBudget: 5, byok: true,
  },
  oil: {
    id: 'oil', name: '油價', provider: '台灣中油（政府資料開放平臺 6339「中油主產品牌價」）',
    endpoint: 'https://vipmbr.cpc.com.tw/opendata/sixtypeoillistprice',
    license: '政府資料開放授權條款第 1 版；免申請',
    docs: ['https://data.gov.tw/dataset/6339', 'https://vipmbr.cpc.com.tw/openData/swagger/index.html'],
    limits: '資料集更新頻率每 7 天；週日中午公布下週調幅、週一 0 時生效。每週最多 2 次（週日 12:30 後一次，沒抓到週一補抓）',
    dailyBudget: 2, byok: false,
  },
};
