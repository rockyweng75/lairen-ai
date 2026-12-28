/** 冰箱門：每個模組的「主紙」貼在同一扇冰箱門上（design/brand.md 的便條紙風格） */
module.exports = {
  title: '冰箱門',
  date: '2026-12-28',
  tags: ['插畫', '便條紙'],
  note: '便條、發票、月曆、保養吊牌、天氣剪報與寵物拍立得，六個模組的紙貼在同一扇門上。',
  size: [640, 800],
  draw: ({ draw, lib, color, pet, W, H }) => {
    const { cloud, heartPath, highlight, linePath, mix, place, r1, seeded, stitch, tone, verticalGradient } = draw;
    const c = color, ink = c.paperInk, rnd = seeded(12);
    const door = mix(c.lifeTint, c.surface, 0.35), edge = mix(door, c.life, 0.35);

    /** 一張紙：落影＋紙＋內容，(x, y) 是中心 */
    const sheet = (x, y, w, h, rot, fill, inner, d) => {
      const shape = d ?? `M0,0H${w}V${h}H0Z`;
      return place(x, y, `<g transform="translate(${-w / 2},${-h / 2})"><path d="${shape}" fill="${ink}" opacity=".14" transform="translate(4 6)"/><path d="${shape}" fill="${fill}" stroke="${mix(fill, ink, 0.18)}" stroke-width="1.2"/>${inner}</g>`, { rot });
    };
    /** 磁鐵：球面漸層加一點反光 */
    const magnet = (x, y, col, R = 13) => { const t = tone(col, c.surface, ink, 'mg'); return `${t.def}<circle cx="${x + 2}" cy="${y + 4}" r="${R}" fill="${ink}" opacity=".2"/><circle cx="${x}" cy="${y}" r="${R}" fill="${t.rad}"/>${highlight(`M${r1(x - R * 0.5)},${r1(y - R * 0.35)}q${r1(R * 0.3)},${r1(-R * 0.4)} ${r1(R * 0.7)},${r1(-R * 0.3)}`, c.surface, 2.2)}`; };
    /** 手寫字用線條代替：略有起伏的一行 */
    const scribble = (x, y, w, col = ink, o = 0.75) => { const p = []; for (let i = 0; i <= w; i += 8) p.push([x + i, y + (rnd() - 0.5) * 3.6]); return `<path d="M${linePath(p)}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`; };
    const box = (x, y, done) => `<rect x="${x}" y="${y - 8}" width="16" height="16" rx="3" fill="none" stroke="${ink}" stroke-width="2.2"/>${done ? `<path d="M${x + 3},${y}l4,5l8,-12" fill="none" stroke="${c.inventory}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}`;
    const tape = (x, y, w, rot) => place(x, y, `<path d="M${-w / 2},-11H${w / 2}l-4,5.5l4,5.5l-4,5.5l4,5.5H${-w / 2}l4,-5.5l-4,-5.5l4,-5.5Z" fill="${c.paperTape}" opacity=".88"/>`, { rot });

    // 倉管：黃色便條，買菜清單
    const note = sheet(176, 178, 210, 196, -2, c.paperNote,
      [[60, 120, true], [96, 92, true], [132, 108, false], [166, 70, false]].map(([y, w, done]) => box(24, y, done) + scribble(54, y, w)).join('') + magnet(105, 14, c.inventory));
    // 家計簿：發票，下緣鋸齒
    const zig = `M0,0H150V232${Array.from({ length: 10 }, (_, i) => `L${150 - i * 15 - 7.5},242L${150 - (i + 1) * 15},232`).join('')}Z`;
    const receipt = sheet(446, 168, 150, 242, 1.6, c.paperReceipt,
      scribble(40, 40, 70) + [70, 94, 118, 142].map((y, i) => scribble(18, y, 48 + (i % 3) * 10, ink, 0.5) + scribble(110, y, 24, ink, 0.5)).join('')
      + `<path d="M18,162H132" stroke="${c.paperRule}" stroke-width="2" stroke-dasharray="5 4"/>` + scribble(18, 184, 36) + `<rect x="86" y="174" width="46" height="18" rx="4" fill="${c.ledgerTint}"/>` + scribble(92, 184, 34, c.ledger, 1) + magnet(75, 12, c.ledger), zig);
    // 家庭計劃：線圈月曆，圈起來的那天
    const days = Array.from({ length: 28 }, (_, i) => { const x = 30 + (i % 7) * 27, y = 74 + Math.floor(i / 7) * 30, off = i % 7 === 0 || i % 7 === 6; return `<circle cx="${x}" cy="${y}" r="4.5" fill="${off ? c.plansHoliday : ink}" opacity="${off ? 0.8 : 0.45}"/>`; }).join('');
    const calendar = sheet(190, 420, 222, 206, 1.4, c.paperNotepad,
      `<rect width="222" height="44" fill="${c.plans}"/>` + scribble(66, 27, 90, c.surface, 0.95)
      + Array.from({ length: 9 }, (_, i) => `<path d="M${19 + i * 23},8V-9" stroke="${c.paperRing}" stroke-width="4" stroke-linecap="round"/>`).join('') + days
      + `<path d="M124,134c0,-15 28,-15 28,1c0,15 -30,14 -29,-2q1,-9 9,-12" fill="none" stroke="${c.plans}" stroke-width="3" stroke-linecap="round" transform="translate(0,1)"/><path d="${heartPath(8)}" transform="translate(192,164)" fill="${c.plans}"/>`);
    // 車輛：牛皮紙吊牌
    const tag = sheet(470, 430, 132, 190, -2, c.paperTag,
      `<circle cx="66" cy="24" r="9" fill="${door}" stroke="${c.paperTagEdge}" stroke-width="4"/>${stitch('M10,34V180H122V34', c.paperTagEdge, 1)}`
      + `<g transform="translate(66,82)" fill="none" stroke="${c.vehicle}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><path d="M-40,12V0Q-40,-6 -33,-7L-22,-9L-12,-22H14L27,-8L36,-6Q41,-4 41,2V12Z" fill="${c.vehicleTint}"/><path d="M1,-21V-8M-20,-8H25"/><circle cx="-22" cy="13" r="8" fill="${c.vehicle}"/><circle cx="24" cy="13" r="8" fill="${c.vehicle}"/></g>`
      + scribble(28, 124, 76) + scribble(28, 146, 52, ink, 0.5), 'M22,0H110L132,24V190H0V24Z')
      + `<path d="M470,356q-6,-20 8,-30" fill="none" stroke="${c.paperTagEdge}" stroke-width="3" stroke-linecap="round"/>` + magnet(479, 324, c.vehicle, 11);
    // 生活資訊：天氣剪報
    const sun = `<g transform="translate(58,62)"><g stroke="${c.caution}" stroke-width="5" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M0,-31V-39" transform="rotate(${a})"/>`).join('')}</g><circle r="22" fill="${c.brandGold}"/></g>`;
    const clipping = sheet(184, 640, 230, 132, -1.4, c.paperClipping,
      sun + place(88, 82, cloud(28, c.surface)) + scribble(140, 38, 66) + scribble(140, 62, 54, ink, 0.5) + scribble(140, 84, 62, ink, 0.5) + scribble(24, 116, 180, ink, 0.35))
      + tape(100, 576, 62, -34) + tape(276, 580, 62, 30);
    // 寵物：拍立得
    const thumb = lib.petCardSvg(lib.applyPetPreset({ ...lib.DEFAULT_PET_PARTS, habit: 'dog', acc: 'scarf' }, 30), { ...lib.DEFAULT_PET_SCENE, far: 'hill', season: 'spring', time: 'day', weather: 'sunny', props: ['flowers'] }, { full: 95, mood: 95, clean: 95, stage: 2 }, 'day', pet, 'pl', false);
    const photo = sheet(452, 636, 178, 196, 2, c.paperPolaroid,
      `<clipPath id="ph"><rect x="13" y="13" width="152" height="136"/></clipPath><g clip-path="url(#ph)">${thumb.replace('<svg ', '<svg x="13" y="13" width="152" height="136" ')}</g>` + scribble(48, 172, 82) + `<path d="${heartPath(7)}" transform="translate(146,170)" fill="${c.pet}"/>`) + magnet(456, 540, c.pet);

    return verticalGradient('door', [mix(door, c.surface, 0.5), door])
      + `<rect width="${W}" height="${H}" rx="36" fill="${edge}"/><rect x="8" y="8" width="${W - 16}" height="${H - 20}" rx="30" fill="url(#door)"/>`
      // 門把
      + `<rect x="585" y="292" width="20" height="230" rx="10" fill="${ink}" opacity=".14" transform="translate(4 6)"/><rect x="585" y="292" width="20" height="230" rx="10" fill="${mix(edge, c.surface, 0.3)}" stroke="${mix(edge, ink, 0.25)}" stroke-width="1.5"/>${highlight('M591,308V500', c.surface, 3, 0.9)}`
      + note + receipt + calendar + tag + clipping + photo;
  },
};
