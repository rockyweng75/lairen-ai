/** 頭上的配件（petAccArt）：每個配件只畫一次，戴到不同動物頭上由程式定位 */
module.exports = {
  title: '頭上的配件',
  date: '2026-12-20',
  tags: ['寵物', '配件'],
  note: '帽子、髮箍與頭上漂浮的小東西；顏色由原色混出亮面與暗面，再加縫線、毛邊與反光。',
  size: [860, 630],
  draw: ({ lib, pet, color, grid, W, H }) => {
    const A = pet.art;
    const keys = lib.PET_ACC_ART_KEYS.filter((k) => ['head', 'float'].includes(lib.PET_ACC_ART[k].slot));
    const cells = keys.map((k) => {
      const [c, d] = lib.petAccColors({ acc: k, accColor: 0 }, pet);
      return `<g transform="translate(70,96) scale(1.7)">${lib.PET_ACC_ART[k].draw({ c, d, s: `stroke="${d}" stroke-width="1.2"`, A })}</g>`;
    });
    return `<rect width="${W}" height="${H}" rx="24" fill="${color.ledgerBg}"/>` + grid(cells, { cols: 6, cell: [140, 122], x: 10, y: 6 });
  },
};
