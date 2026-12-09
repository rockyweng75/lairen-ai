import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_PARTS } from '../src/pet';
import { PET_FACES, petCardSvg, petEmoteSvg, petFaceGrade, petFaceOf, petSvg, petThumbSvg, type PetArtColors } from '../src/petArt';
import { DEFAULT_PET_SCENE } from '../src/pet';
import { petFace, petVitalsLook } from '../src/petVitals';

const ok = { hunger: 80, clean: 80, energy: 80, fun: 80, health: 100 };
// 測試用顏色（只看結構，不看色碼）
const C: PetArtColors = { palettes: Array.from({ length: 10 }, () => ['#aaaaaa', '#bbbbbb', '#cccccc', '#dddddd']), art: new Proxy({}, { get: () => '#123456' }) as Record<string, string> };

describe('petFace 主要表情（一次一個）', () => {
  it('都好時開心；有一項低於 60 時普通', () => {
    expect(petFace(ok)).toBe('happy');
    expect(petFace({ ...ok, fun: 55 })).toBe('ok');
  });
  it('單一需求低於 30 時顯示對應表情', () => {
    expect(petFace({ ...ok, hunger: 29 })).toBe('hungry');
    expect(petFace({ ...ok, clean: 10 })).toBe('dirty');
    expect(petFace({ ...ok, energy: 20 })).toBe('sleepy');
    expect(petFace({ ...ok, fun: 5 })).toBe('bored');
    expect(petFace({ ...ok, hunger: 30 })).toBe('ok');
  });
  it('優先順序：病倒 > 生病 > 餓 > 髒 > 想睡 > 無聊', () => {
    const low = { hunger: 10, clean: 10, energy: 10, fun: 10 };
    expect(petFace({ ...low, health: 0, phase: 'down' })).toBe('down');
    expect(petFace({ ...low, health: 0, phase: 'dead' })).toBe('down');
    expect(petFace({ ...low, health: 30 })).toBe('sick');
    expect(petFace({ ...low, health: 80 })).toBe('hungry');
    expect(petFace({ ...low, hunger: 50, health: 80 })).toBe('dirty');
    expect(petFace({ ...low, hunger: 50, clean: 50, health: 80 })).toBe('sleepy');
    expect(petFace({ ...low, hunger: 50, clean: 50, energy: 50, health: 80 })).toBe('bored');
  });
  it('petVitalsLook 帶出表情', () => {
    expect(petVitalsLook({ ...ok, hunger: 5 }).face).toBe('hungry');
  });
});

describe('petFaceOf（沒有生理需求時依全家狀態）', () => {
  it('有指定 face 時以指定為準', () => {
    expect(petFaceOf({ full: 0, mood: 0, clean: 0, face: 'happy' })).toBe('happy');
  });
  it('餓 > 髒 > 無聊；平均 ≥ 67 開心', () => {
    expect(petFaceOf({ full: 20, mood: 10, clean: 10 })).toBe('hungry');
    expect(petFaceOf({ full: 70, mood: 10, clean: 10 })).toBe('dirty');
    expect(petFaceOf({ full: 70, mood: 10, clean: 70 })).toBe('bored');
    expect(petFaceOf({ full: 70, mood: 70, clean: 70 })).toBe('happy');
    expect(petFaceOf({ full: 50, mood: 50, clean: 50 })).toBe('ok');
  });
  it('分級：開心 2、普通／餓／髒 1、其他 0', () => {
    expect(PET_FACES.map(petFaceGrade)).toEqual([2, 1, 0, 0, 1, 1, 0, 0]);
  });
});

describe('表情作圖', () => {
  const look = { full: 70, mood: 70, clean: 70, stage: 2 };
  it('每種表情都畫得出來，而且彼此不同', () => {
    const svgs = PET_FACES.map((face) => petSvg(DEFAULT_PET_PARTS, { ...look, face }, 'p', 'open', C).svg);
    expect(new Set(svgs).size).toBe(PET_FACES.length);
  });
  it('心情小圖示：普通沒有，其他都有', () => {
    for (const f of PET_FACES) expect(petEmoteSvg(f, C) === '').toBe(f === 'ok');
  });
  it('今天頁卡片有小圖示（晚上睡著是 Zz）；縮圖預設不畫', () => {
    expect(petCardSvg(DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, { ...look, face: 'hungry' }, 'day', C)).toContain('class="emote"');
    expect(petCardSvg(DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, { ...look, face: 'hungry' }, 'night', C)).toContain('>Z<');
    expect(petCardSvg(DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, { ...look, face: 'hungry' }, 'day', C, 'c', false)).not.toContain('class="emote"');
    expect(petThumbSvg(DEFAULT_PET_PARTS, { ...look, face: 'sick' }, C)).not.toContain('class="emote"');
    expect(petThumbSvg(DEFAULT_PET_PARTS, { ...look, face: 'sick' }, C, 't', 'open', true)).toContain('class="emote"');
  });
});
