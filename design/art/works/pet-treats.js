/** 食物、球與互動的手（petFoodSvg、petBallSvg、petHandSvg） */
module.exports = {
  title: '點心、球與手',
  date: '2026-12-24',
  tags: ['寵物', '小物'],
  note: '餵食、丟球、摸頭、搔癢、擊掌時畫面上的小東西。',
  size: [860, 480],
  draw: ({ lib, pet, color, grid, W, H }) => {
    const at = (s, inner) => `<g transform="translate(80,80) scale(${s})">${inner}</g>`;
    const row = (cells, y) => grid(cells, { cols: 5, cell: [160, 150], x: 30, y });
    return `<rect width="${W}" height="${H}" rx="24" fill="${color.surfaceSubtle}"/>`
      + row(lib.PET_FOODS.map(([k], i) => at(3.6, lib.petFoodSvg(k, 0, `t${i}`, pet))), 10)
      + row(lib.PET_BALLS.map(([k]) => at(4, lib.petBallSvg(k, pet))), 160)
      // 手的原點不在正中間，各自調整位置與大小
      + grid([['pat', 1.35, 88, 96], ['poke', 1.75, 74, 82], ['open', 1.35, 100, 100], ['sponge', 3, 100, 84]].map(([k, s, x, y], i) => `<g transform="translate(${x},${y}) scale(${s})">${lib.petHandSvg(k, i, pet)}</g>`), { cols: 4, cell: [200, 150], x: 30, y: 316 });
  },
};
