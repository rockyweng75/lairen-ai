import { describe, expect, it } from 'vitest';
import { isFillerOnly, matchWakeWord } from '../src/ai/wake';

describe('喚醒詞「來人啊」', () => {
  it('只有喚醒詞：command 為空，進入接續聆聽', () => {
    expect(matchWakeWord('來人啊')).toEqual({ command: '' });
    expect(matchWakeWord('來人 AI')).toEqual({ command: '' });
    expect(matchWakeWord('來人。')).toEqual({ command: '' });
  });

  it('喚醒詞後面接指令', () => {
    expect(matchWakeWord('來人啊，衛生紙剩兩包')).toEqual({ command: '衛生紙剩兩包' });
    expect(matchWakeWord('來人AI 買 2 包衛生紙')).toEqual({ command: '買 2 包衛生紙' });
    expect(matchWakeWord('喂，來人啊！冷氣清洗好了，花了 1800')).toEqual({ command: '冷氣清洗好了，花了 1800' });
  });

  it('辨識成簡體、同音字、愛、拼音也算', () => {
    expect(matchWakeWord('来人啊')).toEqual({ command: '' });
    expect(matchWakeWord('萊人愛 洗衣精還有幾瓶')).toEqual({ command: '洗衣精還有幾瓶' });
    expect(matchWakeWord('賴仁啊')).toEqual({ command: '' });
    expect(matchWakeWord('Lai ren a i')).toEqual({ command: '' });
    expect(matchWakeWord('來人 A I，今天天氣')).toEqual({ command: '今天天氣' });
  });

  it('不在句首不觸發，避免誤觸', () => {
    expect(matchWakeWord('今天沒有來人')).toBeNull();
    expect(matchWakeWord('衛生紙剩兩包')).toBeNull();
    expect(matchWakeWord('')).toBeNull();
    expect(matchWakeWord('來')).toBeNull();
  });

  it('語助詞雜音', () => {
    expect(isFillerOnly('嗯')).toBe(true);
    expect(isFillerOnly('喔。')).toBe(true);
    expect(isFillerOnly('買牛奶')).toBe(false);
  });
});
