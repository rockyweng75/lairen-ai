import { petFavoriteFood, petPushes, petRhythm, todayTaipei } from '@home/shared';
import { FlexWidget, SvgWidget } from 'react-native-android-widget';
import { WIDGET_LINKS } from '../../data/widgets';
import { open, Txt } from '../../widgets/kit';
import { widgetRadius as R, widgetSpace as S, widgetType as T, type WidgetPalette } from '../../widgets/theme';
import type { ModuleUi } from '../types';
import { PetPushSettings } from './components/PetPushSettings';
import { PetTodayCard } from './components/PetTodayCard';
import { loadPetPrefs, onPetPrefs } from './components/prefs';
import { petCares, petViews } from './data';
import { PET_WIDGET, PET_WIDGET_OFF, type WidgetPet } from './widget';

/** 寵物狀態小工具（2×2，issue 210）：寵物圖、名字、一句狀態；點開寵物頁 */
export function PetWidget({ data, p }: { data: unknown; p: WidgetPalette }) {
  const pet = (data as WidgetPet | undefined) ?? PET_WIDGET_OFF;
  const to = pet.kind === 'locked' ? WIDGET_LINKS.unlock : WIDGET_LINKS.pet;
  return (
    <FlexWidget {...open(to)} accessibilityLabel={pet.name ? `${pet.name}，${pet.text}` : pet.text}
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[2], alignItems: 'center', justifyContent: 'center', flexDirection: 'column', flexGap: 2 }}>
      {pet.svg ? <SvgWidget svg={pet.svg} style={{ width: 84, height: 78 }} /> : null}
      {pet.name ? <Txt text={pet.name} size={T.title} color={p.ink} bold align="center" /> : null}
      <Txt text={pet.text} size={T.caption} color={pet.kind === 'alive' ? p.ink2 : p.accent} align="center" lines={2} />
    </FlexWidget>
  );
}

/** 電子寵物的畫面擴充點：首頁卡片、通知設定、推播、桌面小工具 */
export const petUi: ModuleUi = {
  key: 'pet',
  HomeCard: PetTodayCard,
  NotificationSettings: PetPushSettings,
  push: {
    // issue 200：預測沒人照顧時何時生病、病倒，預排推播（自己的生病、病倒；家人的病倒；病倒滿 18 小時再一次）；自己的寵物餓、髒、想睡、無聊也推
    plan: async ({ sync, meId, now, sent, afterQuiet }) => {
      const pp = await loadPetPrefs();
      const pets = petViews(sync, todayTaipei(new Date(now))).map((p) => ({ id: p.id, name: p.name, mine: p.id === meId, adoptedAt: p.adoptedAt, cares: petCares(sync, p.id), favorite: petFavoriteFood(p.id), rhythm: petRhythm(p.id) }));
      return petPushes(pets, { mine: pp.pushMine !== false, family: pp.pushFamily !== false, need: pp.pushNeed !== false }, now, sent, afterQuiet);
    },
    subscribe: onPetPrefs,
  },
  widgetViews: { [PET_WIDGET]: PetWidget },
};
