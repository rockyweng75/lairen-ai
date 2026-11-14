import {
  AirVent, Apple, Baby, Banana, Bandage, Battery, Bed, Beef, Beer, Bike, Book, BrushCleaning, Cable, Candy, Car, Carrot, Cat, ChefHat, Citrus, Coffee, Container, Cookie, CookingPot, Croissant, CupSoda, Dog, Droplets, Drumstick, Egg, Fan, Fish, Flame, Footprints, GlassWater, Grape, Ham, HandHeart, Headphones, Heater, IceCreamCone, Lamp, Laptop, Lightbulb, Microwave, Milk, Package, PawPrint, Pen, Pill, Plug, Popcorn, Printer, Refrigerator, Router, Salad, Scissors, Scroll, Shirt, ShowerHead, Smartphone, Snowflake, SoapDispenserDroplet, Sofa, Soup, Speaker, SprayCan, Sprout, Thermometer, Toothbrush, Trash, Tv, Umbrella, WashingMachine, Wheat, Wind, Wine, type LucideIcon,
} from 'lucide-react-native';
import { itemIconOf } from '@home/shared';
import { View } from 'react-native';
import { useTheme } from '../theme';

/** 品項圖示的元件表（名稱與 @home/shared ITEM_ICON_GROUPS 相同） */
const ITEM_ICONS: Record<string, LucideIcon> = {
  'package': Package,
  'plug': Plug,
  'milk': Milk,
  'egg': Egg,
  'wheat': Wheat,
  'croissant': Croissant,
  'soup': Soup,
  'coffee': Coffee,
  'glass-water': GlassWater,
  'cup-soda': CupSoda,
  'beer': Beer,
  'wine': Wine,
  'apple': Apple,
  'banana': Banana,
  'citrus': Citrus,
  'grape': Grape,
  'carrot': Carrot,
  'salad': Salad,
  'fish': Fish,
  'drumstick': Drumstick,
  'beef': Beef,
  'ham': Ham,
  'cookie': Cookie,
  'candy': Candy,
  'popcorn': Popcorn,
  'ice-cream-cone': IceCreamCone,
  'chef-hat': ChefHat,
  'snowflake': Snowflake,
  'container': Container,
  'washing-machine': WashingMachine,
  'soap-dispenser-droplet': SoapDispenserDroplet,
  'spray-can': SprayCan,
  'brush-cleaning': BrushCleaning,
  'trash': Trash,
  'scroll': Scroll,
  'droplets': Droplets,
  'toothbrush': Toothbrush,
  'shower-head': ShowerHead,
  'baby': Baby,
  'pill': Pill,
  'bandage': Bandage,
  'thermometer': Thermometer,
  'hand-heart': HandHeart,
  'cat': Cat,
  'dog': Dog,
  'paw-print': PawPrint,
  'battery': Battery,
  'lightbulb': Lightbulb,
  'cable': Cable,
  'sprout': Sprout,
  'scissors': Scissors,
  'pen': Pen,
  'book': Book,
  'shirt': Shirt,
  'footprints': Footprints,
  'umbrella': Umbrella,
  'air-vent': AirVent,
  'fan': Fan,
  'refrigerator': Refrigerator,
  'microwave': Microwave,
  'cooking-pot': CookingPot,
  'wind': Wind,
  'flame': Flame,
  'heater': Heater,
  'tv': Tv,
  'laptop': Laptop,
  'smartphone': Smartphone,
  'printer': Printer,
  'router': Router,
  'headphones': Headphones,
  'speaker': Speaker,
  'lamp': Lamp,
  'sofa': Sofa,
  'bed': Bed,
  'car': Car,
  'bike': Bike,
};

export function ItemIconGlyph({ icon, size = 20, color }: { icon: string; size?: number; color: string }) {
  const C = ITEM_ICONS[icon] ?? Package;
  return <C size={size} color={color} strokeWidth={size <= 18 ? 2 : 1.8} accessibilityElementsHidden importantForAccessibility='no-hide-descendants' aria-hidden />;
}

/** 物品的圖示方塊：耗材用倉管主色淡底、設備用 info 淡底；自己挑過的圖示優先，否則依名稱配對 */
export function ItemIcon({ item, size = 36 }: { item: { name: string; tags?: readonly string[]; trackingType: 'Consumable' | 'Asset'; icon?: string | null }; size?: number }) {
  const t = useTheme();
  const asset = item.trackingType === 'Asset';
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: t.radius.md, backgroundColor: asset ? t.c.infoTint : t.c.inventoryTint, alignItems: 'center', justifyContent: 'center' }}>
      <ItemIconGlyph icon={itemIconOf(item)} size={Math.round(size * 0.55)} color={asset ? t.c.info : t.c.inventory} />
    </View>
  );
}

