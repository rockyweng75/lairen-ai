import { Bonjour } from 'bonjour-service';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { advertise, MDNS_TYPE, mdnsName, mdnsTxt, relayIdOf } from '../src/mdns';
import { RELAY_VERSION } from '../src/version';

describe('#105-B 區網廣播', () => {
  it('中繼代號第一次產生後沿用；TXT 不含任何密碼', async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'relay-id-')), 'data');
    const id = await relayIdOf(dir);
    expect(id).toMatch(/^[a-f0-9]{8}$/);
    expect(await relayIdOf(dir)).toBe(id);
    expect(mdnsName(id)).toBe(`lairen-relay-${id}`);
    expect(mdnsTxt(id, true)).toEqual({ v: RELAY_VERSION, id, setup: '/setup' });
    expect(mdnsTxt(id, false)).toEqual({ v: RELAY_VERSION, id });
  });

  // 需要 multicast（容器、多數 CI 可用）；CI 上略過避免網路環境不穩
  it.skipIf(!!process.env.CI)('廣播後同一台機器找得到 _lairen._tcp', async () => {
    const stop = advertise({ port: 18787, id: 'ab12cd34', setupPage: true });
    const b = new Bonjour();
    try {
      const found = await new Promise<{ port: number; txt: Record<string, string> }>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 5000);
        b.find({ type: MDNS_TYPE }, (s) => { if (s.txt?.id === 'ab12cd34') { clearTimeout(t); resolve(s as never); } });
      });
      expect(found.port).toBe(18787);
      expect(found.txt).toMatchObject({ v: RELAY_VERSION, id: 'ab12cd34' });
    } finally {
      b.destroy();
      stop();
    }
  });
});
