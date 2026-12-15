import { describe, expect, it } from 'vitest';
import fixture from './fixtures/noble-v1.json';
import * as S from '../src';

/**
 * #181 @noble 2.x 遷移回歸：fixtures/noble-v1.json 由 @noble 1.x（hashes 1.8／ciphers 1.3／curves 1.9）以同一組固定亂數產生。
 * 升級後必須逐位元組產生相同的密文、簽章與雜湊，舊版裝置與舊備份才能互通。
 */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return (n: number) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
      b[i] = x & 255;
    }
    return b;
  };
}

const H = 'h-test';

async function generate() {
  const r = rng(42);
  const out: Record<string, unknown> = {};
  const key = S.generateKey(r);
  out.key = key;
  out.sealJson = S.sealJson(key, { a: 1, t: '中文' }, r);
  const a = S.generateDeviceKeyPair(r), b = S.generateDeviceKeyPair(r);
  out.devA = a; out.devB = b;
  out.wrapGrant = S.wrapGrant(a.privateKey, b.publicKey, { householdId: H, key, epoch: 1 } as never, r);
  const idA = S.generateSoftwareIdentity(r), idB = S.generateSoftwareIdentity(r);
  out.idA = idA; out.idB = idB;
  const sender = { deviceId: 'dA', privateKey: a.privateKey, publicKey: a.publicKey };
  out.hk2 = S.sealHouseholdKey(H, sender, { deviceId: 'dB', publicKey: b.publicKey }, { key, epoch: 2, rotation: 'rot', sync: null }, r);
  out.hk3 = S.sealHouseholdKey(H, sender, { deviceId: 'dB', publicKey: b.publicKey, agree: idB.agree }, { key, epoch: 3, rotation: 'rot3', sync: null }, r);
  const ctx = { householdId: H, member: 'm', recipient: 'dB' };
  out.pk = S.sealForDevice(b.publicKey, 'personal-key', ctx, r);
  out.pk3 = S.sealForDevice(b.publicKey, 'personal-key3', ctx, r, idB.agree);
  out.ks = S.sealKeyShare(H, sender, { deviceId: 'dB', publicKey: b.publicKey }, { share: 'ai:dA', service: 'ai', version: 1, hosts: ['api.example.com'], secret: 'sk-x' } as never, r);
  out.dm = S.sealDirect(H, { member: 'm', ...sender }, [{ deviceId: 'dB', publicKey: b.publicKey }], { id: 'msg1', thread: 't1', text: '晚餐吃什麼', link: null } as never, r);
  out.feed = S.sealFeed({ epoch: 1, keys: { 1: key } }, { v: 1, circle: 'c1', household: H, nick: '王家', version: 1, epoch: 1, items: [], requests: [] } as never, [], r);
  out.backup = await S.encryptBackup({ v: 2, householdId: H, name: '王家', memberId: 'm', key, epoch: 1 } as never, 'correct horse battery', { random: r, kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  out.pin = await S.hashPin('1234', '00112233445566778899aabbccddeeff', 1000);
  const ul = S.unlockKeyPair(r(32));
  out.unlock = { pub: ul.publicKey, code: S.signUnlockCode({ v: 1, id: 'u1', plan: 'tdx', features: ['bus'], exp: null } as never, ul.privateKey) };
  const signer = S.softwareSigner(idA);
  out.identity = await S.signIdentity(H, signer, { member: 'm', deviceId: 'dA', devicePub: a.publicKey }, new Date('2026-01-01T00:00:00Z'));
  out.relay = await S.signRelayRequest({ deviceId: 'device-a', signer }, 'POST', '/h/x/batches', 'body', 1700000000000, r);
  out.ecdh = S.toBase64Url(await signer.ecdh(S.fromBase64Url(idB.agree)));
  out.feedbackClient = S.feedbackClient('r1');
  out.tdxTag = S.tdxClientTag('cid');
  out.alias = S.aliasHash('salt', 'member' as never, '小明');
  out.fp = S.keyFingerprint('salt', { service: 'ai', value: 'sk-x' } as never);
  out.pairing = S.pairingProof('tok', { householdId: H, member: 'm', deviceId: 'dA', publicKey: a.publicKey });
  out.possession = S.possessionProof(key, { householdId: H, member: 'm', deviceId: 'dA', publicKey: a.publicKey, version: 1 });
  return out;
}

describe('@noble 2.x 與 1.x 相容（#181）', () => {
  it('同一組亂數產生與 1.x 相同的密文、簽章、雜湊', async () => {
    expect(JSON.parse(JSON.stringify(await generate()))).toEqual(fixture);
  });

  it('解開 1.x 產生的密文、驗證 1.x 的簽章', async () => {
    const f = fixture as any;
    const b = f.devB;
    expect(S.openJson(f.key, f.sealJson)).toEqual({ a: 1, t: '中文' });
    expect(S.unwrapGrant(b.privateKey, f.devA.publicKey, f.wrapGrant)).toMatchObject({ key: f.key });
    expect(S.openHouseholdKey(H, b.privateKey, f.hk2).key).toBe(f.key);
    const ctx = { householdId: H, member: 'm', recipient: 'dB' };
    expect(S.openForDevice(b.privateKey, f.pk, ctx)).toBe('personal-key');
    expect(S.openKeyShare(H, { deviceId: 'dB', privateKey: b.privateKey }, f.ks).secret).toBe('sk-x');
    const head = { id: 'msg1', thread: 't1', from: 'm', fromDevice: 'dA', fromPub: f.devA.publicKey };
    expect(S.openDirect(H, { deviceId: 'dB', privateKey: b.privateKey }, head, f.dm).text).toBe('晚餐吃什麼');
    expect(S.openFeed({ epoch: 1, keys: { 1: f.key } }, f.feed, { circle: 'c1', household: H }).nick).toBe('王家');
    expect((await S.decryptBackup(f.backup, 'correct horse battery')).name).toBe('王家');
    expect(S.verifyUnlockCode(f.unlock.code, f.unlock.pub, '2026-01-01').ok).toBe(true);
    expect(S.verifyIdentity(H, f.identity, [{ id: 'm', devices: { dA: f.devA.publicKey } }])).toBe(true);
    const h = S.RELAY_SIG_HEADERS;
    const req = { method: 'POST', path: '/h/x/batches', bodyHash: S.bodyHash('body'), ts: f.relay[h.ts], nonce: f.relay[h.nonce], device: 'device-a', sig: f.relay[h.sig] };
    expect(S.verifyRelayRequest(f.idA.sign, req, 1700000000000)).toBe('ok');
  });
});
