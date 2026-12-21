import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_PARTS, PET_PART_OPTIONS, type PetParts } from '../src/pet';
import { petFrameSvg, petPoseEye, petPoseFrameSvg, PET_PHOTO_POSES, type PetArtColors } from '../src/petArt';

const tokens = JSON.parse(readFileSync(resolve(__dirname, '../../../design/tokens.json'), 'utf8'));
const C: PetArtColors = { palettes: tokens.pet.palettes.map((p: { value: string[] }) => p.value), art: tokens.pet.art };
const look = { full: 80, mood: 80, clean: 80, stage: 2 };

describe('合照姿勢', () => {
  it('坐好就是原本的合照圖；其他姿勢會轉動手臂', () => {
    expect(petPoseFrameSvg(DEFAULT_PET_PARTS, look, C, 'open', 'sit')).toBe(petFrameSvg(DEFAULT_PET_PARTS, look, C, 'open'));
    const wave = petPoseFrameSvg(DEFAULT_PET_PARTS, look, C, 'happy', 'wave');
    expect(wave).toMatch(/id="far"[^>]*transform="rotate\(-120/);
    const cheer = petPoseFrameSvg(DEFAULT_PET_PARTS, look, C, 'happy', 'cheer');
    expect(cheer).toMatch(/id="fal"[^>]*transform="rotate\(150/);
  });
  it('比愛心有愛心、睡覺有 Zzz、跳起來整隻往上', () => {
    expect(petPoseFrameSvg(DEFAULT_PET_PARTS, look, C, 'love', 'love')).toContain(C.art.pet9);
    expect(petPoseFrameSvg(DEFAULT_PET_PARTS, look, C, 'closed', 'sleep')).toContain('M-5,-5H5L-5,5H5');
    expect(petPoseFrameSvg(DEFAULT_PET_PARTS, look, C, 'happy', 'jump')).toContain('translate(0,-26)');
  });
  it('每種動物、每個姿勢都畫得出來；表情預設跟著姿勢', () => {
    for (const habit of PET_PART_OPTIONS.habit) for (const p of PET_PHOTO_POSES) {
      const svg = petPoseFrameSvg({ ...DEFAULT_PET_PARTS, habit } as PetParts, look, C, petPoseEye(p.key) ?? 'open', p.key);
      expect(svg).not.toMatch(/undefined|NaN/);
    }
    expect(petPoseEye('sleep')).toBe('closed');
    expect(petPoseEye('sit')).toBeNull();
    expect(new Set(PET_PHOTO_POSES.map((p) => p.label)).size).toBe(PET_PHOTO_POSES.length);
  });
});
