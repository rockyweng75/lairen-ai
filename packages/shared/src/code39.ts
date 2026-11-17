/**
 * Code 39 條碼（手機條碼載具）。
 * 每個字元 9 個元素（條、空交錯，從條開始），n＝窄、w＝寬；字元之間以 1 個窄空分隔；前後加 `*` 起止碼。
 */
export const CODE39_TABLE: Readonly<Record<string, string>> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '+': 'nwnnnwnwn', '/': 'nwnwnnnwn', '*': 'nwnnwnwnn',
  $: 'nwnwnwnnn', '%': 'nnnwnwnwn',
};

/** 手機條碼載具格式：`/` ＋ 7 碼 [0-9A-Z.+-] */
export const CARRIER_PATTERN = /^\/[0-9A-Z.+-]{7}$/;
export const isValidCarrier = (s: string) => CARRIER_PATTERN.test(s);

/** 可以編成 Code 39 的字串（不含 `*`，`*` 只當起止碼） */
export const isCode39Encodable = (s: string) => s.length > 0 && [...s].every((c) => c !== '*' && c in CODE39_TABLE);

export interface Code39Bar {
  /** 寬度（窄＝1 單位、寬＝ratio 單位） */
  width: number;
  /** true＝條（黑）、false＝空（白） */
  dark: boolean;
}

/**
 * 條空序列（含起止碼與字元間隔）。不能編碼的字元會丟出錯誤。
 * @param ratio 寬窄比，預設 3（常見 2–3）
 */
export function code39Bars(value: string, ratio = 3): Code39Bar[] {
  if (!isCode39Encodable(value)) throw new Error(`無法編成 Code 39：${value}`);
  const s = `*${value}*`;
  const out: Code39Bar[] = [];
  for (let i = 0; i < s.length; i++) {
    const p = CODE39_TABLE[s[i]];
    for (let k = 0; k < 9; k++) out.push({ width: p[k] === 'w' ? ratio : 1, dark: k % 2 === 0 });
    if (i < s.length - 1) out.push({ width: 1, dark: false });
  }
  return out;
}

/** 以 1／0 表示的模組序列（1＝黑），方便比對與測試 */
export function code39Modules(value: string, ratio = 2): string {
  return code39Bars(value, ratio).map((b) => (b.dark ? '1' : '0').repeat(b.width)).join('');
}

/**
 * 條碼 SVG（小工具用；App 內用 RN 元件畫）。顏色由呼叫端傳入（來自 design tokens）。
 * 前後保留 10 單位的靜區。
 */
export function code39Svg(value: string, opts: { height: number; unit?: number; ratio?: number; dark: string; light: string }): string {
  const unit = opts.unit ?? 2;
  const quiet = 10 * unit;
  const bars = code39Bars(value, opts.ratio ?? 3);
  let x = quiet;
  const rects: string[] = [];
  for (const b of bars) {
    const w = b.width * unit;
    if (b.dark) rects.push(`<rect x="${x}" y="0" width="${w}" height="${opts.height}"/>`);
    x += w;
  }
  const width = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${opts.height}" viewBox="0 0 ${width} ${opts.height}" preserveAspectRatio="none">`
    + `<rect width="${width}" height="${opts.height}" fill="${opts.light}"/><g fill="${opts.dark}">${rects.join('')}</g></svg>`;
}
