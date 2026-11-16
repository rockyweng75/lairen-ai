/**
 * 品項圖示（線條圖示庫 lucide 的圖示名稱）：依物品名稱與標籤自動配對，完全離線。
 * 同時符合多個關鍵字時取最長的（「咖啡機」優先於「咖啡」）。配不到：耗材 package、設備 plug。
 * 使用者自己挑過的圖示存在 item.icon，優先於自動配對。
 */
export interface ItemIconGroup { key: string; title: string; icons: Array<readonly [string, readonly string[]]> }

export const ITEM_ICON_GROUPS: ItemIconGroup[] = [
  { key: 'food', title: '食品飲料', icons: [
      ['milk', ['牛奶', '鮮奶', '奶粉', '豆漿', '優酪乳', '優格']],
      ['egg', ['雞蛋', '蛋']],
      ['wheat', ['白米', '米', '糙米', '麵粉', '燕麥', '麥片']],
      ['croissant', ['麵包', '吐司', '可頌', '饅頭']],
      ['soup', ['泡麵', '麵條', '義大利麵', '冬粉', '湯包', '湯']],
      ['coffee', ['咖啡', '茶包', '茶葉', '紅茶', '綠茶', '奶茶']],
      ['glass-water', ['礦泉水', '瓶裝水', '水']],
      ['cup-soda', ['汽水', '可樂', '果汁', '飲料', '運動飲料']],
      ['beer', ['啤酒']],
      ['wine', ['紅酒', '白酒', '葡萄酒', '酒']],
      ['apple', ['蘋果', '水果']],
      ['banana', ['香蕉']],
      ['citrus', ['橘子', '柳丁', '檸檬']],
      ['grape', ['葡萄']],
      ['carrot', ['紅蘿蔔', '蔬菜', '青菜', '高麗菜']],
      ['salad', ['沙拉', '生菜']],
      ['fish', ['鮪魚', '鮭魚', '魚', '海鮮', '蝦']],
      ['drumstick', ['雞肉', '雞腿', '雞胸']],
      ['beef', ['牛肉', '豬肉', '肉']],
      ['ham', ['火腿', '培根', '香腸']],
      ['cookie', ['餅乾', '零食', '洋芋片']],
      ['candy', ['糖果', '巧克力', '軟糖']],
      ['popcorn', ['爆米花']],
      ['ice-cream-cone', ['冰淇淋', '冰棒']],
      ['chef-hat', ['醬油', '醋', '鹽', '糖', '胡椒', '調味', '味噌', '油']],
      ['snowflake', ['冷凍', '水餃', '冰塊']],
      ['container', ['罐頭']],
    ] },
  { key: 'clean', title: '清潔用品', icons: [
      ['washing-machine', ['洗衣精', '洗衣粉', '洗衣球', '柔軟精', '衣物']],
      ['soap-dispenser-droplet', ['洗碗精', '洗手乳', '肥皂', '香皂']],
      ['spray-can', ['清潔劑', '漂白水', '芳香劑', '除臭', '殺蟲劑', '酒精']],
      ['brush-cleaning', ['菜瓜布', '海綿', '拖把', '掃把', '刷子', '抹布']],
      ['trash', ['垃圾袋']],
      ['scroll', ['衛生紙', '面紙', '廚房紙巾', '紙巾', '捲筒']],
      ['droplets', ['濕紙巾']],
    ] },
  { key: 'care', title: '個人與健康', icons: [
      ['toothbrush', ['牙刷', '牙膏', '牙線', '漱口水']],
      ['shower-head', ['洗髮', '潤髮', '沐浴', '洗面乳']],
      ['baby', ['尿布', '奶瓶', '嬰兒']],
      ['pill', ['藥', '維他命', '保健', '魚油', '益生菌']],
      ['bandage', ['OK繃', '繃帶', '紗布']],
      ['thermometer', ['體溫計', '溫度計']],
      ['hand-heart', ['衛生棉', '護墊', '口罩']],
    ] },
  { key: 'pet', title: '寵物', icons: [
      ['cat', ['貓砂', '貓糧', '貓罐', '貓']],
      ['dog', ['狗糧', '狗罐', '狗']],
      ['paw-print', ['飼料', '寵物']],
    ] },
  { key: 'home', title: '居家用品', icons: [
      ['battery', ['電池']],
      ['lightbulb', ['燈泡', '燈管']],
      ['plug', ['延長線', '插座']],
      ['cable', ['充電線', '傳輸線']],
      ['sprout', ['肥料', '盆栽', '植物', '種子']],
      ['scissors', ['剪刀']],
      ['pen', ['原子筆', '筆', '文具']],
      ['book', ['書', '筆記本']],
      ['shirt', ['衣服', '襪子', '內衣']],
      ['footprints', ['鞋']],
      ['umbrella', ['雨傘', '傘']],
    ] },
  { key: 'appliance', title: '家電與設備', icons: [
      ['air-vent', ['冷氣', '空調']],
      ['fan', ['電風扇', '風扇', '循環扇']],
      ['refrigerator', ['冰箱']],
      ['washing-machine', ['洗衣機', '烘衣機']],
      ['microwave', ['微波爐', '烤箱', '氣炸鍋']],
      ['cooking-pot', ['電鍋', '鍋', '快煮壺']],
      ['coffee', ['咖啡機']],
      ['glass-water', ['淨水器', '飲水機']],
      ['droplets', ['除濕機', '加濕器']],
      ['wind', ['空氣清淨機', '吹風機', '吸塵器', '掃地機']],
      ['flame', ['熱水器', '瓦斯爐']],
      ['heater', ['暖氣', '電暖器']],
      ['tv', ['電視']],
      ['laptop', ['筆電', '電腦']],
      ['smartphone', ['手機', '平板']],
      ['printer', ['印表機']],
      ['router', ['路由器', '數據機', 'wifi']],
      ['headphones', ['耳機']],
      ['speaker', ['喇叭', '音響']],
      ['lamp', ['檯燈', '燈']],
      ['sofa', ['沙發']],
      ['bed', ['床', '床墊']],
      ['car', ['汽車', '車']],
      ['bike', ['腳踏車', '單車']],
    ] },
];

export const DEFAULT_ITEM_ICON = { Consumable: 'package', Asset: 'plug' } as const;

/** 所有可選的品項圖示（不重複，含預設） */
export const ITEM_ICON_NAMES: string[] = [...new Set(['package', 'plug', ...ITEM_ICON_GROUPS.flatMap((g) => g.icons.map(([i]) => i))])];

const INDEX = ITEM_ICON_GROUPS.flatMap((g) => g.icons.flatMap(([icon, kws]) => kws.map((k) => ({ k: k.toLowerCase(), icon }))))
  .sort((a, b) => b.k.length - a.k.length);

export function matchItemIcon(name: string, tags: readonly string[] = [], tracking: 'Consumable' | 'Asset' = 'Consumable'): { icon: string; by: string | null } {
  const texts = [name, ...tags].map((s) => (s ?? '').toLowerCase());
  for (const e of INDEX) if (texts.some((t) => t.includes(e.k))) return { icon: e.icon, by: e.k };
  return { icon: DEFAULT_ITEM_ICON[tracking], by: null };
}

/** 物品要顯示的圖示：自己挑過的優先，否則自動配對 */
export function itemIconOf(item: { name: string; tags?: readonly string[]; trackingType: 'Consumable' | 'Asset'; icon?: string | null }): string {
  if (item.icon && ITEM_ICON_NAMES.includes(item.icon)) return item.icon;
  return matchItemIcon(item.name, item.tags ?? [], item.trackingType).icon;
}
