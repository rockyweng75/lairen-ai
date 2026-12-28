/** 守夜：貓頭鷹管家站在自家屋脊上，全家都睡了，只剩幾盞燈 */
module.exports = {
  title: '守夜',
  date: '2026-12-28',
  tags: ['插畫', '貓頭鷹管家'],
  note: '大家睡了，管家還醒著：月亮、屋脊、幾盞沒關的燈，用 logo 的錯版墨線畫法。',
  size: [800, 560],
  draw: ({ draw, lib, color, pet, W, H }) => {
    const { cloud, inked, linePath, mix, place, r1, ridgePts, seeded, sparkle, verticalGradient } = draw;
    const { brandInk: ink, brandGold: gold, brandPaper: paper, paperNote: moon, vehicleHero: night, plans, surface } = color;
    const rnd = seeded(28);
    const hill = (y, harm, fill) => `<path d="M${linePath(ridgePts(y, harm, W))}L${W + 16},${H}L-16,${H}Z" fill="${fill}"/>`;

    let stars = '';
    for (let i = 0; i < 70; i++) {
      const x = r1(rnd() * W), y = r1(rnd() * 300), big = rnd() < 0.14;
      if (Math.hypot(x - 400, y - 205) < 190) continue; // 月亮附近留白
      stars += big ? sparkle(x, y, r1(5 + rnd() * 4), paper) : `<circle cx="${x}" cy="${y}" r="${r1(0.8 + rnd() * 1.2)}" fill="${paper}" opacity="${r1(0.4 + rnd() * 0.5)}"/>`;
    }

    // 遠處鄰居的房子：一排剪影，少數窗戶還亮著
    const far = mix(night, ink, 0.6);
    let town = '';
    for (let x = -20; x < W; ) {
      const w = r1(54 + rnd() * 46), h = r1(50 + rnd() * 60), top = r1(H - 70 - h);
      town += rnd() < 0.5 ? `<path d="M${x},${H}V${top}l${r1(w / 2)},-26l${r1(w / 2)},26V${H}Z" fill="${far}"/>` : `<rect x="${x}" y="${top}" width="${w}" height="${H}" fill="${far}"/>`;
      for (let row = 0; row < 3; row++) for (let col = 0; col < 2; col++) {
        const lit = rnd() < 0.3, wx = r1(x + w * (0.26 + col * 0.32)), wy = r1(top + 14 + row * 28);
        if (lit && (wx < 130 || wx > 670)) town += `<rect x="${wx}" y="${wy}" width="12" height="14" rx="1.5" fill="${gold}" opacity=".85"/>`; // 自家後面不畫窗，免得看起來像髒點
      }
      x = r1(x + w + 4);
    }

    // 自家：山牆屋頂、瓦片、兩扇窗（左邊有人還沒睡）、門
    const roof = 'M400,336L668,478Q676,488 662,490H138Q124,488 132,478Z';
    let tiles = '';
    for (let row = 0; row < 5; row++) {
      const y = 372 + row * 25, half = (y - 336) * 1.86 - 16;
      let d = '';
      for (let x = -half; x < half - 6; x += 24) d += `M${r1(400 + x)},${y}q12,11 ${r1(Math.min(24, half - x))},0`;
      tiles += `<path d="${d}" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" opacity=".55"/>`;
    }
    const pane = (x, lit) => inked(`M${x},508h64v52h-64Z`, lit ? moon : mix(night, ink, 0.2), ink, 3) + `<path d="M${x + 32},508V560" stroke="${ink}" stroke-width="2.4"/>`;
    const house = `<rect x="176" y="486" width="448" height="90" fill="${paper}" stroke="${ink}" stroke-width="3.4"/>${pane(222, true)}${pane(514, false)}`
      + inked('M366,560V516Q366,504 378,504H422Q434,504 434,516V560Z', gold, ink, 3) + `<circle cx="424" cy="536" r="3" fill="${ink}"/>`
      + inked(roof, plans, ink, 3.6, 1.5) + tiles;
    // 煙囪與炊煙
    const chimney = inked('M536,404V352h34V424Z', paper, ink, 3) + inked('M530,342h46v12h-46Z', gold, ink, 3)
      + `<path d="M553,330q-14,-16 0,-32t0,-32t4,-28" fill="none" stroke="${paper}" stroke-width="5" stroke-linecap="round" opacity=".45"/>`;

    const cat = lib.petSideSvg(lib.applyPetPreset({ ...lib.DEFAULT_PET_PARTS, habit: 'cat', acc: 'none' }, 30), { full: 90, mood: 90, clean: 90, stage: 0 }, 'n', pet).svg;
    return verticalGradient('sky', [mix(night, ink, 0.35), night, mix(night, plans, 0.28)])
      + `<clipPath id="frame"><rect width="${W}" height="${H}" rx="28"/></clipPath><g clip-path="url(#frame)"><rect width="${W}" height="${H}" fill="url(#sky)"/>${stars}`
      + `<circle cx="400" cy="205" r="176" fill="${moon}" opacity=".12"/><circle cx="400" cy="205" r="154" fill="${moon}"/><g fill="${gold}" opacity=".35"><circle cx="306" cy="172" r="20"/><circle cx="332" cy="270" r="13"/><circle cx="492" cy="126" r="15"/><circle cx="500" cy="262" r="22"/></g>`
      + `<g opacity=".16">${place(150, 150, cloud(58, surface))}${place(668, 214, cloud(80, surface))}</g>`
      + hill(400, [[22, 2, 0.6], [9, 5, 1.9]], mix(night, surface, 0.1)) + town
      + chimney + house
      // 貓頭鷹的腳落在屋脊上（logo 畫布 100 單位，腳底約在 y＝89）
      + place(288, 140, lib.logoArtSvg({ ink, gold, white: surface }, 1), { scale: 2.24 })
      + place(236, 424, cat, { scale: 0.62, rot: -28 }) + '</g>';
  },
};
