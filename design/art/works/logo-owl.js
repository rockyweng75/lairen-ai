/** 產品 logo：彩色圖示與單色剪影（畫法在 packages/shared/src/logoArt.ts） */
module.exports = {
  title: 'Logo「貓頭鷹管家」',
  date: '2026-12-28',
  tags: ['logo'],
  note: '白色心形臉的倉鴞，戴金色單片眼鏡與領結；右邊是 Android 主題圖示用的單色剪影。',
  size: [640, 320],
  draw: ({ lib, color }) => {
    const tile = (x, fill, inner) => `<g transform="translate(${x},20) scale(2.8)"><rect width="100" height="100" rx="22" fill="${fill}"/>${inner}</g>`;
    return tile(20, color.brandPaper, lib.logoArtSvg({ ink: color.brandInk, gold: color.brandGold, white: color.surface }))
      + tile(340, color.brandInk, lib.logoMonoSvg(0.8, color.brandPaper));
  },
};
