/** 十二種寵物的正面坐姿（petSvg，各自套用該習性的預設造型） */
module.exports = {
  title: '十二種寵物',
  date: '2026-12-15',
  tags: ['寵物', '角色'],
  note: '家裡的寵物與台灣動物：頭與身體用超橢圓接合成圓滑外框，再依動物長出耳朵、尾巴與花紋。',
  size: [880, 600],
  draw: ({ lib, pet, color, grid, W, H }) => {
    const look = { full: 90, mood: 90, clean: 90, stage: 2 };
    const cells = lib.PET_PART_OPTIONS.habit.map(([habit], i) => {
      const { svg } = lib.petSvg(lib.applyPetPreset({ ...lib.DEFAULT_PET_PARTS, habit, acc: 'none' }, 30), look, `f${i}`, 'open', pet);
      return `<g transform="translate(110,176) scale(1.15)">${lib.draw.groundShadow(pet.art.black, 42)}${svg}</g>`;
    });
    return `<rect width="${W}" height="${H}" rx="24" fill="${color.brandPaper}"/>` + grid(cells, { cols: 4, cell: [220, 195] });
  },
};
