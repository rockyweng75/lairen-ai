/** 第二批傢俱 30 種（petPropArt） */
module.exports = {
  title: '三十種傢俱',
  date: '2026-12-17',
  tags: ['寵物', '擺設'],
  note: '寵物小窩的傢俱，全部以地面中央為原點，框色是底色調暗 35%。',
  size: [1020, 800],
  draw: ({ lib, pet, color, grid, W, H }) => {
    const cells = Object.values(lib.PET_FURNITURE).map((f) => `<g transform="translate(85,140) scale(1.35)">${f.draw({ A: pet.art, night: false })}</g>`);
    return `<rect width="${W}" height="${H}" rx="24" fill="${color.vehicleBg}"/>` + grid(cells, { cols: 6, cell: [170, 158] });
  },
};
