/** 十二種寵物的側面走路圖（petSideSvg） */
module.exports = {
  title: '側面走路圖',
  date: '2026-12-15',
  tags: ['寵物', '角色'],
  note: '同一隻寵物換成側面：貓狗四腳走、兔子跳、鳥用兩隻細腳，造型和正面坐姿一致。',
  size: [1160, 690],
  draw: ({ lib, pet, color, grid, W, H }) => {
    const look = { full: 90, mood: 90, clean: 90, stage: 2 };
    const cells = lib.PET_PART_OPTIONS.habit.map(([habit], i) => {
      const { svg } = lib.petSideSvg(lib.applyPetPreset({ ...lib.DEFAULT_PET_PARTS, habit, acc: 'none' }, 30), look, `s${i}`, pet);
      return `<g transform="translate(140,196)">${lib.draw.groundShadow(pet.art.black, 50)}${svg}</g>`;
    });
    return `<rect width="${W}" height="${H}" rx="24" fill="${color.plansBg}"/>` + grid(cells, { cols: 4, cell: [280, 214], x: 20, y: 30 });
  },
};
