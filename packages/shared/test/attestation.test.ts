import { readFileSync } from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  attestationChallenge, fromBase64Url, GOOGLE_ATTESTATION_ROOTS, parseCert, revokedSerials, toBase64Url, verifyAttestationChain, verifyCertSignature, verifyIdentityAttestation,
  type DeviceIdentity,
} from '../src';

/** 錄好的樣本：gen.js 產生的測試憑證鏈（硬體 TEE、StrongBox、軟體、challenge 錯、匯入的金鑰）＋真的 Google 根憑證 */
const dir = path.join(__dirname, 'fixtures/attestation');
const F = JSON.parse(readFileSync(path.join(dir, 'chains.json'), 'utf8'));
const roots = [F.root];
const challenge = attestationChallenge(F.householdId, F.deviceId, F.devicePub);
const expectOf = (s: { publicKey: string }) => ({ challenge, publicKey: fromBase64Url(s.publicKey) });
const pemDer = (f: string) => Buffer.from(readFileSync(path.join(dir, f), 'utf8').replace(/-----[^-]+-----|\s/g, ''), 'base64');

describe('Key Attestation 憑證鏈（#59）', () => {
  it('硬體（TEE）與 StrongBox：通過，回報安全等級與序號', () => {
    const hw = verifyAttestationChain(F.hardware.chain, expectOf(F.hardware), { roots });
    expect(hw).toMatchObject({ ok: true, level: 'tee' });
    if (hw.ok) {
      expect(hw.serials[0]).toBe('2001');
      expect(hw.description).toMatchObject({ hwOrigin: 0, deviceLocked: true, verifiedBoot: 0 });
    }
    expect(verifyAttestationChain(F.strongbox.chain, expectOf(F.strongbox), { roots })).toMatchObject({ ok: true, level: 'strongbox' });
  });

  it('軟體金鑰庫、challenge 不符、匯入的金鑰、公鑰不符：拒絕', () => {
    expect(verifyAttestationChain(F.software.chain, expectOf(F.software), { roots })).toEqual({ ok: false, reason: '金鑰不在安全晶片內（軟體金鑰庫）' });
    expect(verifyAttestationChain(F.wrongChallenge.chain, expectOf(F.wrongChallenge), { roots })).toMatchObject({ ok: false, reason: expect.stringContaining('challenge') });
    expect(verifyAttestationChain(F.imported.chain, expectOf(F.imported), { roots })).toMatchObject({ ok: false, reason: expect.stringContaining('產生') });
    expect(verifyAttestationChain(F.hardware.chain, expectOf(F.strongbox), { roots })).toMatchObject({ ok: false, reason: expect.stringContaining('公鑰') });
    // 另一個家庭或另一台裝置的 challenge
    expect(verifyAttestationChain(F.hardware.chain, { ...expectOf(F.hardware), challenge: attestationChallenge('other', F.deviceId, F.devicePub) }, { roots })).toMatchObject({ ok: false });
  });

  it('竄改：葉憑證任一位元組、換掉中間憑證、根不是 Google（預設釘選）都拒絕', () => {
    const leaf = Buffer.from(F.hardware.chain[0], 'base64url');
    // 改 challenge 所在的擴充內容（簽章就不對了）
    const i = leaf.indexOf(Buffer.from(challenge));
    expect(i).toBeGreaterThan(0);
    const bad = Buffer.from(leaf);
    bad[i] ^= 1;
    expect(verifyAttestationChain([bad.toString('base64url'), ...F.hardware.chain.slice(1)], expectOf(F.hardware), { roots })).toMatchObject({ ok: false, reason: '憑證簽章驗證失敗' });
    // 把另一條鏈的葉接到這條（同一個中間憑證簽的，但公鑰對不上）
    expect(verifyAttestationChain([F.strongbox.chain[0], ...F.hardware.chain.slice(1)], expectOf(F.hardware), { roots }).ok).toBe(false);
    // 預設只信任 Google 根
    expect(verifyAttestationChain(F.hardware.chain, expectOf(F.hardware))).toEqual({ ok: false, reason: '根憑證不是 Google 硬體證明根' });
    // 過期（2100 年）
    expect(verifyAttestationChain(F.hardware.chain, expectOf(F.hardware), { roots, now: Date.UTC(2100, 0, 1) })).toMatchObject({ ok: false, reason: expect.stringContaining('過期') });
    // 長度、格式
    expect(verifyAttestationChain([F.hardware.chain[0]], expectOf(F.hardware), { roots }).ok).toBe(false);
    expect(verifyAttestationChain(['AAAA', 'BBBB'], expectOf(F.hardware), { roots })).toEqual({ ok: false, reason: '憑證格式錯誤' });
  });

  it('真的 Google 硬體證明根：自簽驗得過（RSA-4096 SHA-256、ECDSA P-384 SHA-384），公鑰就是釘選的那兩把', () => {
    for (const [f, k] of [['google-root-rsa.crt', 0], ['google-root-ec.crt', 1]] as const) {
      const c = parseCert(pemDer(f));
      expect(verifyCertSignature(c, c)).toBe(true);
      expect(Buffer.from(c.spki).toString('base64')).toBe(GOOGLE_ATTESTATION_ROOTS[k]);
      const tampered = parseCert(pemDer(f));
      tampered.tbs = Uint8Array.from(tampered.tbs);
      tampered.tbs[20] ^= 1;
      expect(verifyCertSignature(tampered, c)).toBe(false);
    }
  });

  it('身分紀錄：簽章與金鑰協商兩條鏈都要通過', () => {
    const r = { member: 'm', deviceId: F.deviceId, devicePub: F.devicePub, sign: F.hardware.publicKey, agree: F.strongbox.publicKey, hw: true, at: '', sig: '', attest: { sign: F.hardware.chain, agree: F.strongbox.chain } } as DeviceIdentity;
    expect(verifyIdentityAttestation(F.householdId, r, { roots })).toMatchObject({ ok: true, level: 'tee' });
    expect(verifyIdentityAttestation(F.householdId, { ...r, attest: { sign: F.hardware.chain, agree: F.software.chain }, agree: F.software.publicKey }, { roots }).ok).toBe(false);
    expect(verifyIdentityAttestation(F.householdId, { ...r, attest: undefined }, { roots })).toEqual({ ok: false, reason: '沒有硬體證明' });
    expect(verifyIdentityAttestation('other-household', r, { roots }).ok).toBe(false);
  });

  it('撤銷清單：REVOKED／SUSPENDED 的序號', () => {
    const s = revokedSerials({ entries: { '2001': { status: 'REVOKED' }, '0abc': { status: 'SUSPENDED' }, ffff: { status: 'OK' } } });
    expect([...s].sort()).toEqual(['2001', 'abc']);
    expect(revokedSerials(null).size).toBe(0);
    void toBase64Url;
  });
});
