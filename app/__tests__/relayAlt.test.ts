import { relayAltOf } from '../src/data/relayAlt';

describe('issue 105 外出用網址', () => {
  it('空的或只有 https:// 視為沒有；外網要 https', () => {
    expect(relayAltOf('')).toBeUndefined();
    expect(relayAltOf('https://')).toBeUndefined();
    expect(relayAltOf(' https://nas.example.ts.net/ ')).toBe('https://nas.example.ts.net');
    expect(() => relayAltOf('http://nas.example.com')).toThrow('外出用網址');
  });
});
