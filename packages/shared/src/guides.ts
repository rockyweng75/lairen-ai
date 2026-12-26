/**
 * #144 App 內使用教學：申請金鑰、同步與家人設定。
 * 純資料，離線可看，不連開發者伺服器；外部連結由 App 用瀏覽器開啟。
 * 官網會改版：每篇標 verifiedAt（最後整理日期），網址集中在這裡與 ONLINE_PROVIDERS／KEY_SHARE_CONSOLE。
 */
import { ONLINE_PROVIDERS, type OnlineProvider } from './ai/online';
import type { ModuleKey } from './modules';
import { PAID_PLATFORMS } from './life/entitlement';
import { KEY_SHARE_CONSOLE } from './sync/keyShare';

export type GuideGroup = 'ai' | 'life' | 'sync';
export type GuideCost = 'free' | 'freeTier' | 'paid' | 'depends';
export type GuideId =
  | 'gemini' | 'claude' | 'openai' | 'compatible'
  | 'cwa' | 'tdx' | 'openMeteo' | 'carrier' | 'walk'
  | 'drive' | 'relay' | 'invite' | 'keyShare' | 'circles';

export interface GuideStep { text: string; /** 官網或 App 上的按鈕名稱 */ button?: string; /** 要複製或輸入的文字 */ code?: string }
export interface GuideLink { label: string; url: string }
export interface Guide {
  id: GuideId;
  group: GuideGroup;
  title: string;
  summary: string;
  cost: GuideCost;
  minutes: number;
  needs: string[];
  /** 設定後資料送到哪裡（沒有送出則省略） */
  sendsTo?: string;
  steps: GuideStep[];
  links: GuideLink[];
  notes: string[];
  verifiedAt: string;
  /** 「前往設定」開啟的 App 內路徑 */
  settingsHref: string;
  /** 需要開啟的模組（未開啟時總覽不列） */
  module?: ModuleKey;
}

export const GUIDE_GROUP_LABEL: Record<GuideGroup, string> = { ai: 'AI 助手', life: '生活資訊', sync: '同步與家人' };
export const GUIDE_COST_LABEL: Record<GuideCost, string> = { free: '免費', freeTier: '有免費額度', paid: '需先儲值', depends: '依服務' };

const AI_SETTINGS = '/assistant?action=settings';
const VERIFIED = '2026-12-04';
const SHARE_NOTE = '金鑰只存在這支手機的加密區；要讓家人也能用，到「家庭與設定 → 家人共用金鑰」分享（家人會用到你的額度）。';
const backToApp = (provider: string): GuideStep => ({ text: `回到來人：助手 → 設定 → 線上模型選「${provider}」，貼上金鑰`, button: '測試並開啟' });

export const GUIDES: readonly Guide[] = [
  {
    id: 'gemini', group: 'ai', title: 'Google Gemini 金鑰', summary: '讓助手看不懂的句子與照片交給 Gemini，有免費額度。',
    cost: 'freeTier', minutes: 3, needs: ['Google 帳號'], sendsTo: 'Google', settingsHref: AI_SETTINGS, verifiedAt: VERIFIED,
    steps: [
      { text: '點下方「開啟 Google AI Studio」，用 Google 帳號登入（第一次要同意服務條款）' },
      { text: '點「Create API key」（建立 API 金鑰），專案用預設的即可', button: 'Create API key' },
      { text: '複製以 AIza 開頭的金鑰', code: 'AIza…' },
      backToApp(ONLINE_PROVIDERS.gemini.name),
    ],
    links: [{ label: '開啟 Google AI Studio', url: ONLINE_PROVIDERS.gemini.keyUrl! }],
    notes: [
      '免費方案有每分鐘與每天的次數上限，超過會暫時失敗，稍後再試即可。',
      '免費方案的內容可能被 Google 用來改進服務；介意的話在 AI Studio 綁定帳單改用付費方案。',
      SHARE_NOTE,
    ],
  },
  {
    id: 'claude', group: 'ai', title: 'Anthropic Claude 金鑰', summary: '用 Claude 回答與辨識照片，按用量付費。',
    cost: 'paid', minutes: 5, needs: ['Email 或 Google 帳號', '信用卡'], sendsTo: 'Anthropic', settingsHref: AI_SETTINGS, verifiedAt: VERIFIED,
    steps: [
      { text: '點下方「開啟 Claude Console」，註冊並登入' },
      { text: '到「Billing」加入信用卡並儲值（最低約 US$5）', button: 'Billing' },
      { text: '到「API Keys」點「Create Key」，名稱填「來人」', button: 'Create Key' },
      { text: '複製以 sk-ant- 開頭的金鑰（只會顯示一次）', code: 'sk-ant-…' },
      backToApp(ONLINE_PROVIDERS.claude.name),
    ],
    links: [{ label: '開啟 Claude Console', url: ONLINE_PROVIDERS.claude.keyUrl! }],
    notes: ['按用量計費；可在 Console 的「Limits」設定每月上限。', 'Claude 的網頁版訂閱和 API 分開計費，訂閱不含 API 額度。', SHARE_NOTE],
  },
  {
    id: 'openai', group: 'ai', title: 'OpenAI 金鑰', summary: '用 OpenAI 模型回答與辨識照片，按用量付費。',
    cost: 'paid', minutes: 5, needs: ['OpenAI 帳號', '信用卡'], sendsTo: 'OpenAI', settingsHref: AI_SETTINGS, verifiedAt: VERIFIED,
    steps: [
      { text: '點下方「開啟 OpenAI Platform」，登入' },
      { text: '到「Settings → Billing」加入信用卡並儲值（最低約 US$5）', button: 'Billing' },
      { text: '到「API keys」點「Create new secret key」', button: 'Create new secret key' },
      { text: '複製以 sk- 開頭的金鑰（只會顯示一次）', code: 'sk-…' },
      backToApp(ONLINE_PROVIDERS.openai.name),
    ],
    links: [{ label: '開啟 OpenAI Platform', url: ONLINE_PROVIDERS.openai.keyUrl! }],
    notes: ['ChatGPT 訂閱和 API 分開計費，訂閱不含 API 額度。', '可在「Limits」設定每月上限。', SHARE_NOTE],
  },
  {
    id: 'compatible', group: 'ai', title: 'OpenRouter、DeepSeek、自架模型', summary: '相容 OpenAI 格式的服務，或家裡電腦跑的 Ollama／LM Studio。',
    cost: 'depends', minutes: 5, needs: ['服務的帳號，或家裡常開的電腦'], sendsTo: '你填的服務', settingsHref: AI_SETTINGS, verifiedAt: VERIFIED,
    steps: [
      { text: '線上服務：在 OpenRouter（Keys）或 DeepSeek（API keys）建立金鑰並複製' },
      { text: '服務網址填到 /v1 為止，OpenRouter：', code: 'https://openrouter.ai/api/v1' },
      { text: 'DeepSeek：', code: 'https://api.deepseek.com/v1' },
      { text: '家裡自架：電腦裝好 Ollama 或 LM Studio 並開啟伺服器，網址填電腦在家裡網路的 IP，金鑰可留空', code: 'http://192.168.1.5:11434/v1' },
      { text: '模型填服務列出的名稱，例：deepseek-chat、qwen3:8b' },
      { text: `回到來人：助手 → 設定 → 線上模型選「${ONLINE_PROVIDERS.compatible.name}」，填服務網址、金鑰、模型`, button: '測試並開啟' },
    ],
    links: [
      { label: '開啟 OpenRouter', url: 'https://openrouter.ai/keys' },
      { label: '開啟 DeepSeek', url: 'https://platform.deepseek.com/api_keys' },
      { label: '下載 Ollama', url: 'https://ollama.com/download' },
    ],
    notes: ['http 網址只能在家裡網路使用；外面的服務必須是 https。', 'LM Studio 預設埠是 1234，Ollama 是 11434。', SHARE_NOTE],
  },
  {
    id: 'cwa', group: 'life', module: 'life', title: '中央氣象署授權碼', summary: '天氣警特報（豪雨、颱風、低溫）用的授權碼，免費。',
    cost: 'free', minutes: 5, needs: ['Email'], sendsTo: '中央氣象署（只送查詢的資料項目）', settingsHref: '/life/settings?source=cwaAlert', verifiedAt: VERIFIED,
    steps: [
      { text: '點下方「開啟氣象資料開放平臺」，點「登入／註冊」，用 Email 註冊並到信箱啟用' },
      { text: '登入後到「會員資訊」，點「取得授權碼」', button: '取得授權碼' },
      { text: '複製以 CWA- 開頭的授權碼', code: 'CWA-…' },
      { text: '回到來人：生活資訊 → 設定 → 資料來源 →「天氣特報」，貼上授權碼', button: '測試連線並儲存' },
    ],
    links: [{ label: '開啟氣象資料開放平臺', url: KEY_SHARE_CONSOLE.cwa! }],
    notes: ['沒填也能用：改用天氣預報的雨量與陣風門檻提醒。', SHARE_NOTE],
  },
  {
    id: 'tdx', group: 'life', module: 'life', title: 'TDX 交通金鑰', summary: '台鐵、高鐵時刻與公車到站用的 Client ID／Secret，免費。',
    cost: 'free', minutes: 10, needs: ['Email'], sendsTo: '交通部 TDX（只送查詢的路線與車站）', settingsHref: '/life/settings?source=tdx', verifiedAt: VERIFIED,
    steps: [
      { text: '點下方「開啟 TDX」，點「會員註冊」，填資料並到信箱驗證（可能要等審核）' },
      { text: '登入後到「會員中心 → 資料服務 → API 金鑰」', button: 'API 金鑰' },
      { text: '複製 Client Id 與 Client Secret 兩個欄位' },
      { text: '回到來人：生活資訊 → 設定 → 資料來源 →「TDX」，貼上兩個欄位', button: '測試連線並儲存' },
    ],
    links: [{ label: '開啟 TDX', url: PAID_PLATFORMS.tdx.signupUrl }],
    notes: ['免費會員每天有呼叫次數上限；來人會快取查詢結果，一般家用夠用。', SHARE_NOTE],
  },
  {
    id: 'openMeteo', group: 'life', module: 'life', title: 'Open-Meteo 金鑰', summary: '一般家用不需要；只有商業用途或用量很大才要。',
    cost: 'freeTier', minutes: 5, needs: ['信用卡（只有訂閱時）'], sendsTo: 'Open-Meteo（只送查詢地點的座標）', settingsHref: '/life/settings?source=openMeteo', verifiedAt: VERIFIED,
    steps: [
      { text: '一般家用不用做任何事：來人預設使用 Open-Meteo 免費方案（非商業、每天少於 10,000 次）' },
      { text: '商業用途或用量很大時，到 Open-Meteo 官網訂閱 API 方案', button: 'Pricing' },
      { text: '訂閱後會收到 API key，複製' },
      { text: '回到來人：生活資訊 → 設定 → 資料來源 →「Open-Meteo」，改用自己的金鑰並貼上', button: '測試連線並儲存' },
    ],
    links: [{ label: '查看 Open-Meteo 方案', url: PAID_PLATFORMS.openMeteo.signupUrl }],
    notes: [SHARE_NOTE],
  },
  {
    id: 'carrier', group: 'life', module: 'inventory', title: '手機條碼載具', summary: '結帳時出示手機條碼，發票自動存進載具，免費。',
    cost: 'free', minutes: 5, needs: ['手機號碼', 'Email'], settingsHref: '/shopping?action=carrier', verifiedAt: VERIFIED,
    steps: [
      { text: '點下方「開啟電子發票平台」，找到「手機條碼申請」' },
      { text: '填手機號碼與 Email，收簡訊驗證碼完成申請，並設定驗證碼（密碼）' },
      { text: '取得 / 開頭、共 8 碼的手機條碼；財政部電子發票 App 也看得到', code: '/ABC1234' },
      { text: '回到來人：採購 →「載具」，輸入手機條碼', button: '儲存' },
    ],
    links: [{ label: '開啟電子發票平台', url: 'https://www.einvoice.nat.gov.tw/' }],
    notes: ['來人只存條碼用來出示，不要把驗證碼（密碼）填進來人。', '勾選「讓家人在賣場模式出示我的載具」，家人也能幫你出示。'],
  },
  {
    id: 'walk', group: 'life', module: 'pet', title: '背景散步與 Health Connect', summary: '帶寵物去散步時手機可以關螢幕，回家記步數、時間與距離。',
    cost: 'free', minutes: 3, needs: ['Android 手機（有內建計步器）', '已領養寵物'], settingsHref: '/pet', verifiedAt: '2026-12-26',
    steps: [
      { text: '電子寵物 → 下方「散步」→ 打開「背景散步」，允許「體能活動」權限' },
      { text: '想要更準、有實際距離（含手錶）：點「連結 Health Connect」，允許讀取步數與距離', button: '連結 Health Connect' },
      { text: '操作列點「去散步」，手機可以關螢幕放口袋；通知列會顯示「散步中」', button: '去散步' },
      { text: '回到家按寵物頁或通知上的「回家」，記一筆散步並跳出散步日記卡', button: '回家' },
    ],
    links: [{ label: '安裝 Health Connect', url: 'https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata' }],
    notes: ['只同步日期、步數、分鐘與距離給家人，不含位置與路線。', '忘了按回家：1 小時沒走動會自動結束，時間記到最後走動的時候；最長 10 小時。', '散步中重開機：有 Health Connect 會改用它的步數，否則只算重開機後的步數。'],
  },
  {
    id: 'drive', group: 'sync', title: 'Google 雲端硬碟同步', summary: '家人共用一個雲端硬碟資料夾同步，不用自架伺服器。',
    cost: 'free', minutes: 5, needs: ['Google 帳號'], sendsTo: 'Google 雲端硬碟（只有加密檔案）', settingsHref: '/household?setup=drive', verifiedAt: VERIFIED,
    steps: [
      { text: '家庭與設定 → 同步方式 →「Google 雲端硬碟（共用資料夾）」', button: '登入 Google' },
      { text: '選「建立新資料夾」，點「建立資料夾並開始同步」', button: '建立資料夾並開始同步' },
      { text: '到 Google 雲端硬碟，把「來人-家庭名稱」資料夾分享給家人，權限選「編輯者」' },
      { text: '家人加入家庭後，登入被分享的 Google 帳號，選「使用已分享的資料夾」並貼上資料夾連結', button: '連結並開始同步' },
    ],
    links: [{ label: '開啟 Google 雲端硬碟', url: 'https://drive.google.com/' }],
    notes: ['檔案都是加密的，Google 看不到內容。', '移除家人時，記得到雲端硬碟取消分享資料夾。'],
  },
  {
    id: 'relay', group: 'sync', title: '家裡的伺服器（自架同步）', summary: '用 NAS 或常開的電腦當同步中繼，資料不經過任何雲端。',
    cost: 'free', minutes: 15, needs: ['NAS 或常開的電腦（能跑 Docker）'], sendsTo: '家裡的伺服器（只有加密資料）', settingsHref: '/household?setup=relay', verifiedAt: VERIFIED,
    steps: [
      { text: '在 NAS 安裝 Docker（Synology 用 Container Manager、QNAP 用 Container Station）' },
      { text: '建立專案，貼上這份 docker-compose 內容後啟動（完整內容見下方連結）', code: 'image: ghcr.io/rockyweng75/lairen-relay:latest' },
      { text: '手機連家裡 Wi-Fi，用瀏覽器開 NAS 的設定網頁（IP 換成 NAS 的）', code: 'http://192.168.1.10:8787/setup' },
      { text: '回到來人：家庭與設定 → 同步 →「家裡的伺服器」，掃描設定網頁上的 QR Code（Android 也可在「家裡找到的伺服器」點選後輸入配對碼）', button: '掃描中繼 QR Code' },
    ],
    links: [{ label: 'NAS 安裝與外出連線教學', url: 'https://github.com/rockyweng75/lairen-ai/blob/main/docs/nas-relay.md' }, { label: '下載 Docker', url: 'https://www.docker.com/get-started/' }],
    notes: ['QR Code 只有伺服器位址與 10 分鐘的一次性配對碼，不含家庭金鑰；家人之後用「邀請家人」加入即可。', 'http 網址只能在家裡 Wi-Fi 同步；外出也要同步請設定 Tailscale 等 https 網址（教學見連結），App 會自動切換。'],
  },
  {
    id: 'invite', group: 'sync', title: '邀請家人', summary: '讓家人的手機加入你的家，一起看庫存、待辦與帳單。',
    cost: 'free', minutes: 2, needs: ['家人的手機'], settingsHref: '/household', verifiedAt: VERIFIED,
    steps: [
      { text: '家庭與設定 →「邀請家人」，畫面會出現 QR Code', button: '邀請家人' },
      { text: '家人安裝來人，開啟後選「加入家人的家」，掃描 QR Code', button: '加入家人的家' },
      { text: '不在身邊時點「改用文字傳送」，用通訊軟體傳給家人', button: '改用文字傳送' },
      { text: '設定好同步方式（Google 雲端硬碟或家裡的伺服器），家人的資料才會互通' },
    ],
    links: [],
    notes: ['邀請碼含有家庭金鑰，只傳給家人，不要貼在公開的地方。'],
  },
  {
    id: 'keyShare', group: 'sync', title: '家人共用金鑰', summary: '把你設定好的 AI、氣象署、TDX 金鑰分享給家人的手機。',
    cost: 'free', minutes: 2, needs: ['已在這支手機設定好的金鑰'], settingsHref: '/key-share', verifiedAt: VERIFIED,
    steps: [
      { text: '先在自己的手機設定好金鑰（例：Gemini、氣象署授權碼）' },
      { text: '家庭與設定 →「家人共用金鑰」，打開要分享的項目' },
      { text: '家人的手機同步後就會使用，畫面顯示「○○ 分享」' },
      { text: '換金鑰時只要在你的手機更新，家人會自動收到新版' },
    ],
    links: [],
    notes: [
      '每台家人裝置各加密一份，只有那台解得開；同步伺服器與雲端硬碟只看到密文。',
      '家人用的是你的額度與費用。',
      '家庭金鑰、個人帳金鑰、同步權杖不能分享。',
      '移除家人或裝置後，建議到服務商後台換新金鑰。',
    ],
  },
  {
    id: 'circles', group: 'sync', module: 'inventory', title: '親友圈', summary: '和親戚、朋友家互相借東西，只分享你標記的物品。',
    cost: 'free', minutes: 3, needs: ['親友也在用來人'], settingsHref: '/circles', verifiedAt: VERIFIED,
    steps: [
      { text: '家庭與設定 →「親友圈」→「建立親友圈」，填圈名稱與你家的暱稱', button: '建立親友圈' },
      { text: '親友家在同一頁點「加入親友圈」，掃描你的邀請 QR Code', button: '加入親友圈' },
      { text: '到物品頁點「分享到親友圈」，標記願意借出的物品', button: '分享到親友圈' },
    ],
    links: [],
    notes: ['只分享你標記的物品名稱、狀態與備註，不含位置、價格與家計簿。'],
  },
];

export const guideById = (id: string): Guide | undefined => GUIDES.find((g) => g.id === id);

/** 線上模型供應商對應的教學 */
export const guideForProvider = (p: OnlineProvider): GuideId => p;

/** 總覽要列的教學：需要模組的只在模組開啟時列 */
export function visibleGuides(moduleOn: (m: ModuleKey) => boolean): Guide[] {
  return GUIDES.filter((g) => !g.module || moduleOn(g.module));
}

// ── 設定狀態（只看「有沒有設定」，不碰金鑰內容）──

export type GuideState = { kind: 'set' } | { kind: 'shared'; by: string } | { kind: 'waiting'; by: string } | { kind: 'unset' } | { kind: 'locked' };

export interface GuideStatusInput {
  /** 這台自己的線上模型（已開啟且設定完整才給） */
  ownOnline: OnlineProvider | null;
  /** 家人分享的線上模型（關閉「使用家人分享的金鑰」時為 null） */
  sharedOnline: { provider: OnlineProvider; by: string } | null;
  /** 這台自己的生活資訊金鑰 */
  ownLife: { cwa: boolean; tdx: boolean; openMeteo: boolean };
  /** 家人分享的生活資訊金鑰（擁有者名稱） */
  lifeSharedBy: Partial<Record<'cwa' | 'tdx' | 'openMeteo', string>>;
  /** 有效分享但還沒收到這台的封裝 */
  waiting: Partial<Record<'ai' | 'cwa' | 'tdx' | 'openMeteo', string>>;
  sync: 'relay' | 'gdrive' | null;
  carrier: boolean;
  /** 家庭成員數（含自己） */
  members: number;
  /** 這台正在分享給家人的金鑰數 */
  sharing: number;
  circles: number;
  /** 上鎖且尚未解鎖的模組：不為了顯示狀態而解鎖 */
  locked: (m: ModuleKey) => boolean;
}

const fromFlags = (own: boolean, by: string | undefined, wait: string | undefined): GuideState =>
  own ? { kind: 'set' } : by ? { kind: 'shared', by } : wait ? { kind: 'waiting', by: wait } : { kind: 'unset' };

export function guideState(id: GuideId, s: GuideStatusInput): GuideState {
  const g = guideById(id);
  if (g?.module && s.locked(g.module)) return { kind: 'locked' };
  switch (id) {
    case 'gemini': case 'claude': case 'openai': case 'compatible':
      if (s.ownOnline === id) return { kind: 'set' };
      if (!s.ownOnline && s.sharedOnline?.provider === id) return { kind: 'shared', by: s.sharedOnline.by };
      return { kind: 'unset' };
    case 'cwa': case 'tdx': case 'openMeteo':
      return fromFlags(s.ownLife[id], s.lifeSharedBy[id], s.waiting[id]);
    case 'carrier': return s.carrier ? { kind: 'set' } : { kind: 'unset' };
    case 'drive': return s.sync === 'gdrive' ? { kind: 'set' } : { kind: 'unset' };
    case 'relay': return s.sync === 'relay' ? { kind: 'set' } : { kind: 'unset' };
    case 'invite': return s.members > 1 ? { kind: 'set' } : { kind: 'unset' };
    case 'keyShare': return s.sharing > 0 ? { kind: 'set' } : { kind: 'unset' };
    case 'circles': return s.circles > 0 ? { kind: 'set' } : { kind: 'unset' };
    // 背景散步開關只存在寵物模組的裝置設定，教學頁不讀（一律顯示未設定）
    case 'walk': return { kind: 'unset' };
  }
}

export function guideStateLabel(st: GuideState): string {
  switch (st.kind) {
    case 'set': return '已設定';
    case 'shared': return `已設定（${st.by}分享）`;
    case 'waiting': return `等待${st.by}分享`;
    case 'locked': return '已上鎖';
    case 'unset': return '未設定';
  }
}

// ── 首頁「開始使用」的「設定 AI 助手」任務（只在本機判斷，不寫進同步的 onboarding 紀錄）──

export const AI_TASK_KEY = 'ai' as const;
export const AI_TASK_LABEL = '設定 AI 助手';
export type AiTaskState = { kind: 'done' } | { kind: 'waiting'; by: string } | { kind: 'todo' };

export function aiTaskState(s: { ownOnline: boolean; sharedOnline: boolean; waitingBy: string | null; localAvailable: boolean }): AiTaskState {
  if (s.ownOnline || s.sharedOnline || s.localAvailable) return { kind: 'done' };
  if (s.waitingBy) return { kind: 'waiting', by: s.waitingBy };
  return { kind: 'todo' };
}

export const aiTaskLabel = (st: AiTaskState): string => (st.kind === 'waiting' ? `等待${st.by}分享 AI 金鑰` : AI_TASK_LABEL);
/** 任務點下去去哪：等待分享時看家人共用金鑰，其餘看 Gemini 教學 */
export const aiTaskRoute = (st: AiTaskState): string => (st.kind === 'waiting' ? '/key-share' : '/guides/gemini');
