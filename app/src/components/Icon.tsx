import {
  ZoomIn, Flashlight, Pause, Type, BellOff, Bluetooth, Palette, RotateCw, Plane, BatteryLow, Keyboard, HardDrive, ScanEye, ShieldAlert, BellRing, Usb, History, LayoutGrid, Lock, Moon, Volume2, VolumeX, ArrowLeftRight, Barcode, SlidersHorizontal, Vote, Cake, CalendarSync, Gift,
  ArrowRight, Banknote, Bell, Box, CalendarClock, CalendarDays, Camera, Car, ChartColumn, ChartPie, Check, ChevronDown, ChevronUp, Delete, ChevronLeft, ChevronRight,
  Circle, CircleCheck, CircleDot, Cloud, Coins, CreditCard, Ellipsis, FileText, Fuel, Gamepad2, Hammer, House, Image, Info, Landmark, LayoutDashboard,
  Lightbulb, ListChecks, Mic, MicOff, ArrowUp, ArrowDown, LayoutList, Pencil, Minus, ArrowLeft, ExternalLink, MapPin, Network, Package, PawPrint, Footprints, PackageMinus, PiggyBank, Plug, PlugZap, Plus, QrCode, Receipt, RefreshCw, Repeat, ScanBarcode,
  Search, SendHorizontal, Server, Settings, ShieldCheck, ShoppingBasket, ShoppingCart, Smartphone, Sparkles, Square, SquareCheck, SquareParking, Star,
  Tag, Target, Trash2, Bed, Bus, CloudRain, CloudSun, Droplets, KeyRound, Siren, Sun, Thermometer, TrainFront, Umbrella, Wind, CloudFog, CloudDrizzle, CloudSnow, CloudLightning, CloudRainWind, SunMedium, Leaf, CalendarOff, Phone, PhoneCall, MessageSquare, MessageCircle, Mail, BookUser, Share2, Link, TrendingDown, TrendingUp, TriangleAlert, Undo2, User, Users, Utensils, Wallet, Wifi, Wrench, X, Zap, Calculator, Timer, Scale, Split, Heart, Map as MapIcon, type LucideIcon,
} from 'lucide-react-native';
import { View } from 'react-native';
import { useTheme } from '../theme';

/**
 * 線條圖示（design/brand.md「圖示」）：24 格線、筆畫 1.8（20px 以下 2）、圓角端點與轉角，
 * 顏色跟隨文字。名稱用用途命名，換圖只改這裡，全 App 一致。
 */
const ICONS = {
  // 導覽
  home: House, items: Package, shopping: ShoppingCart, locations: MapPin, family: Users, assistant: Sparkles,
  calendar: CalendarDays, todo: ListChecks, goal: Target, poll: Vote, anniversary: Cake, calendarSync: CalendarSync, gift: Gift, overview: LayoutDashboard, report: ChartColumn, budget: ChartPie, stats: ChartColumn,
  // 動作
  add: Plus, minus: Minus, swipe: ArrowLeft, open: ExternalLink, edit: Pencil, pencil: Pencil, delete: Trash2, postpone: ArrowRight, settings: Settings, back: ChevronLeft, forward: ChevronRight,
  chevronDown: ChevronDown, chevronUp: ChevronUp, backspace: Delete, close: X, check: Check, bell: Bell, scan: ScanBarcode, camera: Camera, search: Search, undo: Undo2, sync: RefreshCw,
  qr: QrCode, send: SendHorizontal, repeat: Repeat, mic: Mic, micOff: MicOff, stop: Square, moveUp: ArrowUp, moveDown: ArrowDown, customize: LayoutList, menu: LayoutGrid, moon: Moon, lock: Lock, volume: Volume2, mute: VolumeX,
  // 狀態
  info: Info, warning: TriangleAlert, done: CircleCheck, pending: Circle, checked: SquareCheck, unchecked: Square, star: Star, tip: Lightbulb,
  up: TrendingUp, down: TrendingDown,
  // 倉管
  consumable: Package, asset: Plug, box: Box, expiry: CalendarClock, lowStock: PackageMinus, tag: Tag, photo: Image, document: FileText, receipt: Receipt,
  history: History, replace: ArrowLeftRight, barcode: Barcode, adjust: SlidersHorizontal, warranty: ShieldCheck,
  // 車輛
  car: Car, fuel: Fuel, charge: PlugZap, service: Wrench, repair: Hammer, tax: Receipt, insurance: ShieldCheck, parking: SquareParking,
  // 家計簿
  wallet: Wallet, piggy: PiggyBank, dining: Utensils, daily: ShoppingBasket, utility: Zap, fun: Gamepad2, other: CircleDot, salary: Banknote, sell: Coins,
  cash: Banknote, card: CreditCard, mobilePay: Smartphone, bank: Landmark, more: Ellipsis,
  // 電子寵物（issue 147）
  pet: PawPrint, walk: Footprints,
  tools: Calculator, timer: Timer, compare: Scale, split: Split,
  // ＃291 看與聽
  magnifier: ZoomIn, torch: Flashlight, freeze: Pause, textSize: Type,
  // ＃289 手機設定小幫手、＃292 可疑權限健檢
  dnd: BellOff, bluetooth: Bluetooth, colors: Palette, rotate: RotateCw, airplane: Plane, battery: BatteryLow, keyboard: Keyboard, storage: HardDrive,
  accessibility: ScanEye, deviceAdmin: ShieldAlert, notifyAccess: BellRing, usb: Usb,
  // 同步與成員
  cloud: Cloud, server: Server, wifi: Wifi, network: Network, user: User, admin: ShieldCheck,
  // 生活資訊
  weather: CloudSun, sun: Sun, rain: CloudRain, umbrella: Umbrella, wind: Wind, humidity: Droplets, temp: Thermometer, train: TrainFront, bus: Bus,
  quilt: Bed, key: KeyRound, alert: Siren, refresh: RefreshCw, place: MapPin,
  // issue 102 天氣狀況與指標（圖示＋數值）
  clear: Sun, partly: CloudSun, cloudy: Cloud, fog: CloudFog, drizzle: CloudDrizzle, heavyRain: CloudRainWind, snow: CloudSnow, thunder: CloudLightning,
  uv: SunMedium, air: Leaf, dayOff: CalendarOff, rise: ArrowUp, fall: ArrowDown, flat: Minus,
  // issue 106 通訊錄（通訊軟體不用品牌標誌，以通用圖示＋文字標示）
  // #55 支持開發
  heart: Heart, roadmap: MapIcon,
  phone: Phone, emergencyCall: PhoneCall, sms: MessageSquare, chat: MessageCircle, mail: Mail, contacts: BookUser, share: Share2, link: Link,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, color, strokeWidth, label, testID }: { name: IconName; size?: number; color?: string; strokeWidth?: number; label?: string; testID?: string }) {
  const t = useTheme();
  const C = ICONS[name];
  return (
    <C
      size={size}
      color={color ?? t.c.ink2}
      strokeWidth={strokeWidth ?? (size <= 18 ? 2 : 1.8)}
      absoluteStrokeWidth={false}
      testID={testID}
      accessibilityLabel={label}
      accessibilityElementsHidden={!label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
      aria-hidden={!label}
    />
  );
}

/** 圖示放在淡色圓角底上（清單列的耗材／設備、通知類別等） */
export function IconTile({ name, tint, color, size = 36 }: { name: IconName; tint: string; color: string; size?: number }) {
  const t = useTheme();
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: t.radius.md, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={Math.round(size * 0.55)} color={color} />
    </View>
  );
}
