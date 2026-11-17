import { describe, expect, it } from 'vitest';
import { code39Bars, code39Modules, code39Svg, isCode39Encodable, isValidCarrier } from '../src';

describe('Code 39', () => {
  it('起止碼與字元的模組序列符合標準（寬＝2 模組）', () => {
    // 標準表：* = 100101101101、A = 110101001011、字元間 1 個窄空
    expect(code39Modules('A')).toBe(['100101101101', '110101001011', '100101101101'].join('0'));
  });

  it('載具字元（/ . + -）的序列', () => {
    // / = 100100101001、. = 110010101101、+ = 100101001001、- = 100101011011、0 = 101001101101
    expect(code39Modules('/')).toBe(['100101101101', '100100101001', '100101101101'].join('0'));
    const m = code39Modules('.+-0');
    expect(m).toBe(['100101101101', '110010101101', '100101001001', '100101011011', '101001101101', '100101101101'].join('0'));
  });

  it('每個字元 9 個元素＋字元間隔，條空交錯並以條開始與結束', () => {
    const bars = code39Bars('/AB12C3D');
    // (8 碼 + 2 起止) × 9 + 9 個間隔
    expect(bars).toHaveLength(10 * 9 + 9);
    expect(bars[0].dark).toBe(true);
    expect(bars[bars.length - 1].dark).toBe(true);
    for (let i = 1; i < bars.length; i++) expect(bars[i].dark).not.toBe(bars[i - 1].dark);
    // 每個字元 3 個寬元素
    for (let c = 0; c < 10; c++) expect(bars.slice(c * 10, c * 10 + 9).filter((b) => b.width === 3)).toHaveLength(3);
  });

  it('不能編碼的字元會丟出錯誤', () => {
    expect(isCode39Encodable('/AB12C3D')).toBe(true);
    expect(isCode39Encodable('ab')).toBe(false);
    expect(isCode39Encodable('A*B')).toBe(false);
    expect(isCode39Encodable('')).toBe(false);
    expect(() => code39Bars('a')).toThrow();
  });

  it('SVG 使用呼叫端給的顏色並含靜區', () => {
    const svg = code39Svg('/AB12C3D', { height: 60, unit: 2, dark: '#111111', light: '#FFFFFF' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('fill="#111111"');
    expect(svg).toContain('fill="#FFFFFF"');
    // 黑條數量＝5 個條 × 10 字元
    expect(svg.match(/<rect x=/g)).toHaveLength(50);
    const units = code39Bars('/AB12C3D').reduce((a, b) => a + b.width, 0);
    expect(svg).toContain(`width="${units * 2 + 40}"`);
  });

  it('載具格式：/ 加 7 碼 [0-9A-Z.+-]', () => {
    expect(isValidCarrier('/AB12C3D')).toBe(true);
    expect(isValidCarrier('/A.B+C-1')).toBe(true);
    expect(isValidCarrier('/ab12c3d')).toBe(false);
    expect(isValidCarrier('/AB12C3')).toBe(false);
    expect(isValidCarrier('/AB12C3DE')).toBe(false);
    expect(isValidCarrier('AB12C3DX')).toBe(false);
    expect(isValidCarrier('/AB 2C3D')).toBe(false);
  });
});
