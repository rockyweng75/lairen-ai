/** 第一次使用的空間與物品範本（data-model「第一次使用」） */
export const SPACE_TEMPLATES = ['客廳', '廚房', '浴室', '主臥室', '次臥室', '陽台', '儲藏室', '玄關', '書房'] as const;
export type SpaceTemplate = (typeof SPACE_TEMPLATES)[number];

export const ITEM_TEMPLATE_GROUPS = ['日用品', '清潔用品', '個人護理', '食品', '飲料', '調味料', '醫藥箱', '寵物', '設備耗材'] as const;
export type ItemTemplateGroup = (typeof ITEM_TEMPLATE_GROUPS)[number];

export interface ItemTemplate {
  key: string;
  name: string;
  group: ItemTemplateGroup;
  baseUnit: string;
  /** 常見包裝換算（例：衛生紙 1 串＝12 包） */
  conversions?: Array<{ unitName: string; factorToBase: number }>;
  defaultSpace: SpaceTemplate;
  trackExpiry: boolean;
  /** 比對用關鍵字／別名（發票品名配對、搜尋用；可含名稱本身與常見品牌） */
  keywords: string[];
}

type Conv = Array<{ unitName: string; factorToBase: number }>;
const c = (...pairs: Array<[string, number]>): Conv => pairs.map(([unitName, factorToBase]) => ({ unitName, factorToBase }));
const tpl = (key: string, name: string, group: ItemTemplateGroup, baseUnit: string, defaultSpace: SpaceTemplate, trackExpiry: boolean, keywords: string[], conversions?: Conv): ItemTemplate =>
  conversions ? { key, name, group, baseUnit, conversions, defaultSpace, trackExpiry, keywords } : { key, name, group, baseUnit, defaultSpace, trackExpiry, keywords };

/** 72 項、9 組。key 一旦發佈不可更改（Item.templateKey 會記住） */
export const ITEM_TEMPLATES: readonly ItemTemplate[] = [
  // 日用品（12）
  tpl('tissue', '衛生紙', '日用品', '包', '儲藏室', false, ['抽取式衛生紙', '抽取衛生紙', '抽衛', '衛生紙', '舒潔', '五月花', '春風', '倍潔雅', '可沖式'], c(['串', 12], ['箱', 72])),
  tpl('kitchen-towel', '廚房紙巾', '日用品', '捲', '廚房', false, ['廚房紙', '擦手紙', '廚房用紙'], c(['串', 6])),
  tpl('wet-wipes', '濕紙巾', '日用品', '包', '儲藏室', false, ['濕巾', '柔濕巾', '純水濕巾', '擦拭巾'], c(['串', 3])),
  tpl('facial-tissue', '面紙', '日用品', '盒', '客廳', false, ['盒裝面紙', '面紙盒', '平版衛生紙']),
  tpl('garbage-bag', '垃圾袋', '日用品', '捲', '廚房', false, ['清潔袋', '垃圾專用袋', '專用垃圾袋']),
  tpl('cling-wrap', '保鮮膜', '日用品', '捲', '廚房', false, ['保鮮膜', '耐熱保鮮膜', '妙潔', '大王保鮮']),
  tpl('foil', '鋁箔紙', '日用品', '捲', '廚房', false, ['鋁箔', '錫箔紙']),
  tpl('zip-bag', '夾鏈袋', '日用品', '盒', '廚房', false, ['夾鏈', '密封袋', '保鮮袋', '拉鍊袋']),
  tpl('battery-aa', '電池（3 號）', '日用品', '顆', '儲藏室', false, ['3號電池', '三號電池', 'AA', '鹼性電池3號', '碳鋅電池3號', '金頂3號', '國際牌3號'], c(['排', 4])),
  tpl('battery-aaa', '電池（4 號）', '日用品', '顆', '儲藏室', false, ['4號電池', '四號電池', 'AAA', '鹼性電池4號', '碳鋅電池4號', '金頂4號', '國際牌4號'], c(['排', 4])),
  tpl('bulb', '燈泡', '日用品', '顆', '儲藏室', false, ['LED燈泡', '球泡', '燈管', 'E27']),
  tpl('mask', '口罩', '日用品', '片', '玄關', false, ['醫用口罩', '平面口罩', '立體口罩'], c(['盒', 50])),
  // 清潔用品（10）
  tpl('detergent', '洗衣精', '清潔用品', '瓶', '陽台', false, ['洗衣液', '洗衣劑', '濃縮洗衣', '補充包洗衣', '一匙靈', '白蘭', '橘子工坊洗衣', '妙管家洗衣'], c(['箱', 4])),
  tpl('laundry-pods', '洗衣球', '清潔用品', '盒', '陽台', false, ['洗衣膠囊', '洗衣凝膠球', '洗衣凝珠', 'Ariel', '寶僑洗衣球']),
  tpl('softener', '衣物柔軟精', '清潔用品', '瓶', '陽台', false, ['柔軟精', '柔順劑', '香香豆', '熊寶貝']),
  tpl('bleach', '漂白水', '清潔用品', '瓶', '陽台', false, ['漂白劑', '次氯酸', '潔白劑']),
  tpl('dish-soap', '洗碗精', '清潔用品', '瓶', '廚房', false, ['洗碗液', '碗盤清潔', '餐具洗潔精', '沙拉脫', '泡舒']),
  tpl('sponge', '菜瓜布', '清潔用品', '片', '廚房', false, ['海綿', '洗碗海綿', '科技海綿', '鋼刷'], c(['包', 3])),
  tpl('toilet-cleaner', '浴廁清潔劑', '清潔用品', '瓶', '浴室', false, ['浴廁', '馬桶清潔', '浴室清潔', '魔術靈浴室', '穩潔浴室', '潔廁']),
  tpl('glass-cleaner', '玻璃清潔劑', '清潔用品', '瓶', '儲藏室', false, ['玻璃清潔', '穩潔玻璃', '魔術靈玻璃']),
  tpl('floor-cleaner', '地板清潔劑', '清潔用品', '瓶', '儲藏室', false, ['地板清潔', '地板清潔液', '芳香清潔劑']),
  tpl('dehumidifier-box', '除濕盒', '清潔用品', '盒', '儲藏室', false, ['除濕', '吸濕盒', '除溼盒', '克潮靈', '除濕包', '集水袋'], c(['組', 3])),
  // 個人護理（11）
  tpl('shampoo', '洗髮精', '個人護理', '瓶', '浴室', false, ['洗髮乳', '洗髮露', '洗髮', '海倫仙度絲', '潘婷', '飛柔', '多芬洗髮']),
  tpl('conditioner', '潤髮乳', '個人護理', '瓶', '浴室', false, ['潤髮', '護髮乳', '潤絲精', '潤髮精']),
  tpl('body-wash', '沐浴乳', '個人護理', '瓶', '浴室', false, ['沐浴露', '沐浴精', '沐浴', '香皂', '肥皂']),
  tpl('face-wash', '洗面乳', '個人護理', '條', '浴室', false, ['洗面', '洗顏', '潔顏', '洗面慕斯']),
  tpl('toothpaste', '牙膏', '個人護理', '條', '浴室', false, ['牙膏', '高露潔', '黑人牙膏', '舒酸定', '牙周適']),
  tpl('toothbrush', '牙刷', '個人護理', '支', '浴室', false, ['牙刷', '刷頭', '電動牙刷刷頭'], c(['組', 4])),
  tpl('floss', '牙線', '個人護理', '盒', '浴室', false, ['牙線棒', '牙線']),
  tpl('razor-blade', '刮鬍刀片', '個人護理', '片', '浴室', false, ['刮鬍刀', '刀片', '替換刀頭', '吉列'], c(['盒', 4])),
  tpl('sanitary-pad', '衛生棉', '個人護理', '包', '浴室', false, ['衛生棉', '護墊', '蘇菲', '靠得住', '好自在']),
  tpl('lotion', '乳液', '個人護理', '瓶', '主臥室', false, ['身體乳', '乳液', '保濕乳', '凡士林']),
  tpl('sunscreen', '防曬乳', '個人護理', '瓶', '玄關', true, ['防曬', '隔離霜', 'SPF', '防曬噴霧']),
  // 食品（10）
  tpl('rice', '白米', '食品', '包', '廚房', true, ['米', '白米', '糙米', '池上米', '壽司米', '蓬萊米', '香米']),
  tpl('eggs', '雞蛋', '食品', '顆', '廚房', true, ['蛋', '雞蛋', '洗選蛋', '鮮蛋', '土雞蛋'], c(['盒', 10])),
  tpl('milk', '鮮奶', '食品', '瓶', '廚房', true, ['鮮乳', '牛奶', '牛乳', '林鳳營', '瑞穗', '光泉', '低脂鮮'], c(['箱', 12])),
  tpl('toast', '吐司', '食品', '條', '廚房', true, ['吐司', '土司', '麵包', '白吐司', '全麥吐司']),
  tpl('noodles', '泡麵', '食品', '包', '儲藏室', true, ['速食麵', '杯麵', '碗麵', '拉麵', '來一客', '滿漢', '維力', '統一麵', '科學麵'], c(['袋', 5], ['箱', 30])),
  tpl('oatmeal', '麥片', '食品', '包', '廚房', true, ['燕麥', '燕麥片', '穀片', '玉米片', '桂格']),
  tpl('canned', '罐頭', '食品', '罐', '儲藏室', true, ['罐頭', '鮪魚罐', '肉醬', '玉米粒', '鯖魚'], c(['組', 3])),
  tpl('dumplings', '冷凍水餃', '食品', '包', '廚房', true, ['水餃', '餃子', '煎餃', '鍋貼', '餛飩', '冷凍食品']),
  tpl('biscuits', '餅乾', '食品', '包', '客廳', true, ['餅乾', '洋芋片', '蘇打餅', '零食', '夾心餅']),
  tpl('nuts', '堅果', '食品', '包', '客廳', true, ['堅果', '綜合堅果', '杏仁', '腰果', '核桃', '花生']),
  // 飲料（6）
  tpl('water', '礦泉水', '飲料', '瓶', '儲藏室', true, ['礦泉水', '純水', '飲用水', '包裝水', '鹼性水', '悅氏', '多喝水'], c(['箱', 24])),
  tpl('coffee-beans', '咖啡豆', '飲料', '包', '廚房', true, ['咖啡豆', '咖啡粉', '研磨咖啡', '濾掛咖啡']),
  tpl('instant-coffee', '即溶咖啡', '飲料', '包', '廚房', true, ['即溶咖啡', '三合一', '二合一', '雀巢', '咖啡隨身包'], c(['盒', 30])),
  tpl('tea-bags', '茶包', '飲料', '包', '廚房', true, ['茶包', '紅茶包', '綠茶包', '立頓', '烏龍茶包'], c(['盒', 25])),
  tpl('juice', '果汁', '飲料', '瓶', '廚房', true, ['果汁', '柳橙汁', '蘋果汁', '蔬果汁']),
  tpl('soy-milk', '豆漿', '飲料', '瓶', '廚房', true, ['豆漿', '豆奶', '無糖豆漿', '豆乳']),
  // 調味料（8）
  tpl('soy-sauce', '醬油', '調味料', '瓶', '廚房', true, ['醬油', '醬油膏', '金蘭', '萬家香', '龜甲萬', '薄鹽醬油']),
  tpl('salt', '鹽', '調味料', '包', '廚房', false, ['食鹽', '海鹽', '精鹽', '玫瑰鹽', '台鹽']),
  tpl('sugar', '糖', '調味料', '包', '廚房', false, ['砂糖', '白糖', '二砂', '冰糖', '黑糖', '台糖']),
  tpl('cooking-oil', '食用油', '調味料', '瓶', '廚房', true, ['沙拉油', '葵花油', '橄欖油', '芥花油', '大豆油', '玄米油', '苦茶油']),
  tpl('vinegar', '醋', '調味料', '瓶', '廚房', true, ['白醋', '烏醋', '水果醋', '糯米醋']),
  tpl('rice-wine', '米酒', '調味料', '瓶', '廚房', false, ['米酒', '料理米酒', '紅標米酒', '料酒']),
  tpl('pepper', '胡椒粉', '調味料', '罐', '廚房', true, ['胡椒', '白胡椒', '黑胡椒', '胡椒鹽']),
  tpl('ketchup', '番茄醬', '調味料', '瓶', '廚房', true, ['蕃茄醬', '番茄醬', '可果美']),
  // 醫藥箱（5）
  tpl('bandage', 'OK 繃', '醫藥箱', '片', '客廳', true, ['OK繃', 'ok繃', '繃帶', '透氣膠帶', '人工皮'], c(['盒', 20])),
  tpl('alcohol', '酒精', '醫藥箱', '瓶', '客廳', true, ['酒精', '75%酒精', '乾洗手', '消毒酒精', '酒精棉片']),
  tpl('fever-medicine', '退燒藥', '醫藥箱', '盒', '客廳', true, ['退燒', '普拿疼', '止痛藥', '解熱鎮痛']),
  tpl('cold-medicine', '感冒藥', '醫藥箱', '盒', '客廳', true, ['感冒', '綜合感冒', '咳嗽藥', '喉糖']),
  tpl('thermometer-battery', '體溫計電池', '醫藥箱', '顆', '客廳', false, ['水銀電池', '鈕扣電池', 'LR41', 'CR2032']),
  // 寵物（3）
  tpl('pet-food', '飼料', '寵物', '包', '儲藏室', true, ['飼料', '貓飼料', '狗飼料', '貓糧', '狗糧', '主食罐', '貓罐', '狗罐']),
  tpl('cat-litter', '貓砂', '寵物', '包', '陽台', false, ['貓砂', '豆腐砂', '礦砂', '松木砂']),
  tpl('pee-pad', '尿布墊', '寵物', '包', '儲藏室', false, ['尿布墊', '寵物尿布', '尿墊', '寵物墊']),
  // 設備耗材（7）
  tpl('ac-filter', '冷氣濾網', '設備耗材', '片', '儲藏室', false, ['冷氣濾網', '空調濾網', '冷氣濾網片']),
  tpl('water-filter', '淨水器濾心', '設備耗材', '支', '廚房', false, ['濾心', '濾芯', '淨水濾心', '濾水壺濾心', 'Brita']),
  tpl('air-purifier-filter', '空氣清淨機濾網', '設備耗材', '片', '儲藏室', false, ['清淨機濾網', 'HEPA', '空清濾網', '活性碳濾網']),
  tpl('vacuum-bag', '吸塵器集塵袋', '設備耗材', '個', '儲藏室', false, ['集塵袋', '吸塵器袋', '吸塵器濾網', '集塵盒濾網'], c(['包', 5])),
  tpl('dehumidifier-filter', '除濕機濾網', '設備耗材', '片', '儲藏室', false, ['除濕機濾網', '除溼機濾網']),
  tpl('printer-ink', '印表機墨水', '設備耗材', '個', '書房', false, ['墨水匣', '墨水', '碳粉匣', '碳粉', '連供墨水']),
  tpl('coffee-filter', '咖啡機濾紙', '設備耗材', '張', '廚房', false, ['咖啡濾紙', '濾紙', '濾杯濾紙'], c(['包', 100])),
];

/** 依名稱或關鍵字搜尋範本（忽略大小寫、全半形、空白） */
export function searchItemTemplates(query: string, list: readonly ItemTemplate[] = ITEM_TEMPLATES): ItemTemplate[] {
  const q = foldText(query);
  if (!q) return [...list];
  return list.filter((t) => foldText(t.name).includes(q) || t.keywords.some((k) => { const f = foldText(k); return f.includes(q) || (q.length >= 2 && q.includes(f) && f.length >= 2); }));
}

/** 比對用正規化：全形轉半形、英文小寫、移除空白與常見標點 */
export function foldText(s: string): string {
  return s
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .toLowerCase()
    .replace(/[\s()（）[\]【】「」『』.,，。、\-_/\\*~～!！?？:：;；'"`]+/g, '');
}

export const ONBOARDING_TASK_KEYS = ['household', 'spaces', 'itemQty', 'carrier', 'invite'] as const;
export type OnboardingTaskKey = (typeof ONBOARDING_TASK_KEYS)[number];
export const ONBOARDING_TASK_LABEL: Record<OnboardingTaskKey, string> = {
  household: '建立你的家', spaces: '設定家裡的空間', itemQty: '填寫常用物品的數量', carrier: '設定手機條碼載具', invite: '邀請家人加入',
};
