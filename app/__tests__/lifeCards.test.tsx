import { DEFAULT_LIFE_SETTINGS, lifeCardOn, lifeCards, mainLifeCards, type LifeSettings } from '@home/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { CardsSheet } from '../src/modules/life/components/settings/CardsSheet';
import { ThemeProvider } from '../src/theme';

async function setup(settings: LifeSettings = DEFAULT_LIFE_SETTINGS) {
  const saved: LifeSettings[] = [];
  await render(<ThemeProvider scheme="light"><CardsSheet visible settings={settings} tdx={false} onClose={() => {}} onSave={(n) => saved.push(n)} /></ThemeProvider>);
  return saved;
}

describe('自訂今天頁', () => {
  it('開關卡片：打開常用車班', async () => {
    const saved = await setup();
    await fireEvent(screen.getByTestId('card-on-rail'), 'valueChange', true);
    expect(lifeCardOn(lifeCards(saved[0].cards), 'rail')).toBe(true);
  });

  it('上移油價；第一張不能再上移', async () => {
    const saved = await setup();
    await fireEvent.press(screen.getByTestId('card-up-oil'));
    const main = mainLifeCards(lifeCards(saved[0].cards));
    expect(main.indexOf('oil')).toBeLessThan(main.indexOf('recall'));
    expect(screen.getByTestId('card-up-suspension')).toBeDisabled();
  });

  it('關掉「連假」提醒、恢復預設', async () => {
    const saved = await setup();
    await fireEvent.press(screen.getByTestId('tip-group-holiday'));
    expect(saved[0].hiddenTips).toEqual(['holiday']);
    await fireEvent.press(screen.getByText('恢復預設'));
    expect(saved[1].cards).toBeUndefined();
    expect(saved[1].hiddenTips).toBeUndefined();
  });

  it('天氣關掉時，逐 3 小時與空品的開關不能按', async () => {
    await setup({ ...DEFAULT_LIFE_SETTINGS, cards: [{ id: 'weather', on: false }] });
    const sw = screen.getByTestId('card-on-hourly');
    expect(sw.props.disabled ?? sw.props.enabled === false).toBe(true);
  });
});

describe('自訂生活資訊：分類（issue 64）', () => {
  it('關掉油價分類；車班沒有 TDX 金鑰時鎖住', async () => {
    const saved = await setup();
    await fireEvent(screen.getByTestId('cat-on-oil'), 'valueChange', false);
    expect(saved[0].categories?.find((c) => c.id === 'oil')?.on).toBe(false);
    expect(screen.getByTestId('cat-locked-rail')).toBeTruthy();
  });

  it('關掉宜忌', async () => {
    const saved = await setup();
    await fireEvent(screen.getByTestId('yiji-on'), 'valueChange', false);
    expect(saved[0].yiJi).toBe(false);
  });
});
