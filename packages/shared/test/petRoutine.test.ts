import { describe, expect, it } from 'vitest';
import { petRoutine } from '../src/petRoutine';

const at = (hm: string) => Date.parse(`2026-12-16T${hm}:00+08:00`);

describe('寵物作息（issue 206）', () => {
  it('勿擾時段（含跨午夜）優先，其次早上、中午', () => {
    const q = { quietFrom: '22:00', quietTo: '07:00' };
    expect(petRoutine(at('23:30'), q)).toBe('quiet');
    expect(petRoutine(at('06:30'), q)).toBe('quiet');
    expect(petRoutine(at('07:30'), q)).toBe('morning');
    expect(petRoutine(at('12:30'), q)).toBe('noon');
    expect(petRoutine(at('15:00'), q)).toBe('day');
    expect(petRoutine(at('06:30'), { quietFrom: null, quietTo: null })).toBe('morning');
    expect(petRoutine(at('13:00'), { quietFrom: '12:00', quietTo: '13:30' })).toBe('quiet');
    expect(petRoutine(at('23:30'), null)).toBe('day');
  });
});
