/** 八種狀態表情（petThumbSvg 加心情小圖示） */
module.exports = {
  title: '八種表情',
  date: '2026-12-08',
  tags: ['寵物', '表情'],
  note: '開心、普通、無聊、想睡、髒髒、肚子餓、不舒服、病倒，各有眼睛嘴巴與頭上的小圖示。',
  size: [880, 420],
  draw: ({ lib, pet, color, grid, W, H }) => {
    const cells = lib.PET_FACES.map((face, i) => {
      const eyes = face === 'happy' ? 'happy' : face === 'sleepy' || face === 'down' ? 'closed' : 'open';
      const svg = lib.petThumbSvg({ ...lib.DEFAULT_PET_PARTS, color: i }, { full: 70, mood: 70, clean: 70, stage: 2, face }, pet, `e${i}`, eyes, true);
      return svg.replace('<svg ', '<svg x="10" y="14" width="200" height="185" ');
    });
    return `<rect width="${W}" height="${H}" rx="24" fill="${color.lifeBg}"/>` + grid(cells, { cols: 4, cell: [220, 200] });
  },
};
