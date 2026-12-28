/** 六種場景，各配一個季節、時段、天氣與一隻寵物（petCardSvg） */
const SET = [
  ['hill', 'grass', 'spring', 'day', 'sunny', 'rabbit', ['flowers', 'tree']],
  ['city', 'brick', 'autumn', 'dusk', 'sunny', 'dog', ['bench', 'lamp']],
  ['forest', 'grass', 'summer', 'dawn', 'fog', 'deer', ['tent']],
  ['sea', 'sand', 'summer', 'day', 'cloudy', 'magpie', ['pool']],
  ['street', 'brick', 'winter', 'night', 'snow', 'twbear', ['lamp', 'mailbox']],
  ['window', 'wood', 'autumn', 'day', 'rain', 'cat', ['sofa', 'rug', 'plant']],
];
module.exports = {
  title: '四季場景',
  date: '2026-12-09',
  tags: ['寵物', '場景'],
  note: '山丘、城市、森林、海邊、街景、室內：遠近六層分開畫，顏色隨季節、時段與天氣混合。',
  size: [1260, 660],
  draw: ({ lib, pet, grid }) => {
    const look = { full: 90, mood: 90, clean: 90, stage: 2 };
    const cells = SET.map(([far, ground, season, time, weather, habit, props], i) => {
      const parts = lib.applyPetPreset({ ...lib.DEFAULT_PET_PARTS, habit, acc: 'none' }, 30);
      const svg = lib.petCardSvg(parts, { ...lib.DEFAULT_PET_SCENE, far, ground, season, time, weather, props }, look, time, pet, `c${i}`, false);
      return `<clipPath id="k${i}"><rect width="400" height="300" rx="20"/></clipPath><g clip-path="url(#k${i})">${svg.replace('<svg ', '<svg width="400" height="300" ')}</g>`;
    });
    return grid(cells, { cols: 3, cell: [420, 320], x: 10, y: 10 });
  },
};
