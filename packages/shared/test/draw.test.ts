import { describe, expect, it } from 'vitest';
import * as D from '../src/draw';
import { draw, petDarken } from '../src';

const A = '#102030', B = '#f0e0d0'; // 測試用色

describe('作圖工具庫', () => {
  it('從 @home/shared 以 draw 匯出；寵物的調暗用同一份', () => {
    expect(draw.mix).toBe(D.mix);
    expect(petDarken).toBe(D.darken);
  });
  it('混色：0 是原色、1 是目標色，格式固定 #rrggbb', () => {
    expect(D.mix(A, B, 0)).toBe(A);
    expect(D.mix(A, B, 1)).toBe(B);
    expect(D.mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(D.darken('#ffffff', 1)).toBe('#000000');
    expect(D.mix('#000000', '#0a0a0a', 0.1)).toBe('#010101');
  });
  it('固定種子的亂數每次一樣，落在 0～1', () => {
    const a = D.seeded(7), b = D.seeded(7), c = D.seeded(8);
    const xs = Array.from({ length: 50 }, a);
    expect(xs).toEqual(Array.from({ length: 50 }, b));
    expect(xs).not.toEqual(Array.from({ length: 50 }, c));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  it('圓滑外框會封閉並通過每個點', () => {
    const ring = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    const { d, poly } = D.smoothPath(ring);
    expect(d).toMatch(/^M0,0C.*0,0Z$/);
    for (const [x, y] of ring) expect(poly.some(([a, b]) => a === x && b === y)).toBe(true);
  });
  it('稜線首尾高度相同，可以左右接成一圈', () => {
    const harm = [[14, 3, 2.2], [7, 7, 0.4]];
    expect(D.ridgeAt(180, harm, 0, 800)).toBeCloseTo(D.ridgeAt(180, harm, 800, 800), 6);
  });
  it('立體上色：引用的漸層都有定義，前綴可以分開', () => {
    const t = D.tone(A, '#ffffff', '#000000', 'zz');
    for (const u of [t.lin, t.rad]) expect(t.def).toContain(`id="${/#(.*)\)/.exec(u)![1]}"`);
    expect(t.lin).toContain('#zz');
  });
  it('位置：沒有旋轉、縮放時不多寫', () => {
    expect(D.place(1.26, 2, 'x')).toBe('<g transform="translate(1.3,2)">x</g>');
    expect(D.place(0, 0, 'x', { rot: 5, scale: 2 })).toContain('translate(0,0) rotate(5) scale(2)');
  });
  it('小元件都畫得出來，而且只用傳進來的顏色', () => {
    const all = [D.starPath(10), D.heartPath(10), D.sparkle(0, 0, 3, A), D.cloud(20, A), D.leaf(0, 0, 9, 30, A, B), D.flower(0, 0, 6, A, B, A, B), D.pom(0, 0, 5, A, B), D.fluff(-20, 20, 0, 8, A, B), D.highlight('M0,0h1', A), D.stitch('M0,0h1', A), D.groundShadow(A, 20), D.inked('M0,0h9v9Z', A, B), D.verticalGradient('g', [A, B])].join('');
    expect(all).not.toMatch(/undefined|NaN/);
    expect(new Set(all.match(/#[0-9a-f]{6}/g))).toEqual(new Set([A, B]));
  });
});
