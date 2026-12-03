import { readFileSync } from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  attestationExclusions, basicLevelAllowed, DEFAULT_HOUSEHOLD_RULE, deviceTrust, effectiveProtections, INVITE_LONG_TTL_MS, inviteFreshness, normalizeHouseholdRule, selfHostEligible, trustedSelfHostActive,
  type DeviceIdentity,
} from '../src';

const F = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/attestation/chains.json'), 'utf8'));
const roots = [F.root];
const lan = { kind: 'relay' as const, url: 'http://192.168.1.20:8787', token: 't' };
const pub = { kind: 'relay' as const, url: 'https://relay.example.com', token: 't' };
const nas = { kind: 'relay' as const, url: 'https://nas.local:8787', token: 't' };
const drive = { kind: 'gdrive' as const, folderId: 'f' };

describe('信任的自架環境與「基本」等級（#59）', () => {
  it('只有私有網段（或這台標記為自架）的中繼才算自架', () => {
    expect(selfHostEligible(lan)).toBe(true);
    expect(selfHostEligible(pub)).toBe(false);
    expect(selfHostEligible(nas)).toBe(false); // 主機名稱可被 DNS 改到公網
    expect(selfHostEligible(nas, true)).toBe(true);
    expect(selfHostEligible(drive, true)).toBe(false);
    expect(selfHostEligible(null)).toBe(false);
  });
  it('網址改成公網：信任的自架環境不再生效；「基本」不能選', () => {
    const rule = { ...DEFAULT_HOUSEHOLD_RULE, trustedSelfHost: true };
    expect(trustedSelfHostActive(rule, lan)).toBe(true);
    expect(trustedSelfHostActive(rule, pub)).toBe(false);
    expect(basicLevelAllowed(null)).toBe(true);
    expect(basicLevelAllowed(lan)).toBe(true);
    expect(basicLevelAllowed(pub)).toBe(false);
    expect(basicLevelAllowed(drive)).toBe(false);
  });
  it('延長的邀請碼最長 24 小時；一般邀請超過 16 分鐘算竄改', () => {
    const now = Date.now();
    const exp = new Date(now + 23 * 3600_000).toISOString();
    expect(inviteFreshness(exp, now)).toBe('expired');
    expect(inviteFreshness(exp, now, INVITE_LONG_TTL_MS)).toBe('ok');
    expect(inviteFreshness(new Date(now + 25 * 3600_000).toISOString(), now, INVITE_LONG_TTL_MS)).toBe('expired');
  });
  it('規則正規化：壞資料退回預設', () => {
    expect(normalizeHouseholdRule(null)).toEqual(DEFAULT_HOUSEHOLD_RULE);
    expect(normalizeHouseholdRule({ requireAttestation: 'yes', allowUnverified: ['a', 'a', 3] })).toEqual({ requireAttestation: false, trustedSelfHost: false, allowUnverified: ['a'] });
    expect(normalizeHouseholdRule({ requireAttestation: true, isDeleted: true })).toEqual(DEFAULT_HOUSEHOLD_RULE);
  });
});

describe('家庭規則「新裝置需要硬體證明」（#59）', () => {
  const ident = (deviceId: string, s: { chain: string[]; publicKey: string }, a: { chain: string[]; publicKey: string }): DeviceIdentity =>
    ({ member: 'dad', deviceId, devicePub: F.devicePub, sign: s.publicKey, agree: a.publicKey, hw: true, at: '', sig: '', attest: { sign: s.chain, agree: a.chain } });
  const members = [{ id: 'dad', devices: { [F.deviceId]: F.devicePub, 'tablet-0001': 'x' } }, { id: 'mom', devices: { 'mom-0001': 'y' } }];
  const identities = { [F.deviceId]: ident(F.deviceId, F.hardware, F.strongbox) };

  it('有硬體證明的裝置算已驗證；其他標示未驗證與原因', () => {
    const t = deviceTrust({ householdId: F.householdId, members, identities, rule: DEFAULT_HOUSEHOLD_RULE, roots });
    expect(t.find((x) => x.deviceId === F.deviceId)).toMatchObject({ status: 'verified', level: 'tee' });
    expect(t.find((x) => x.deviceId === 'tablet-0001')).toMatchObject({ status: 'unverified', reason: expect.stringContaining('最高') });
    // 移除的裝置不列
    expect(deviceTrust({ householdId: F.householdId, members, identities, rule: DEFAULT_HOUSEHOLD_RULE, roots, revokedDevices: new Set(['mom-0001']) }).map((x) => x.deviceId)).not.toContain('mom-0001');
  });

  it('撤銷清單有它的序號：改成未驗證', () => {
    const t = deviceTrust({ householdId: F.householdId, members, identities, rule: DEFAULT_HOUSEHOLD_RULE, roots, revoked: new Set(['1001']) });
    expect(t.find((x) => x.deviceId === F.deviceId)).toMatchObject({ status: 'unverified', reason: expect.stringContaining('撤銷') });
  });

  it('換金鑰排除：規則開啟才排除；「仍然信任」與信任的自架環境不排除', () => {
    const rule = { ...DEFAULT_HOUSEHOLD_RULE, requireAttestation: true, allowUnverified: ['mom-0001'] };
    const t = deviceTrust({ householdId: F.householdId, members, identities, rule, roots });
    expect(attestationExclusions(t, rule, false)).toEqual(['tablet-0001']);
    expect(attestationExclusions(t, rule, true)).toEqual([]);
    expect(attestationExclusions(t, DEFAULT_HOUSEHOLD_RULE, false)).toEqual([]);
  });

  it('設定頁列出實際生效的保護', () => {
    const p = effectiveProtections({ platform: 'native', level: 'basic', rule: { ...DEFAULT_HOUSEHOLD_RULE, trustedSelfHost: true, requireAttestation: true }, sync: lan, signedOnly: false });
    const m = Object.fromEntries(p.map((x) => [x.key, x]));
    expect(m.local.on).toBe(false);
    expect(m.secrets.on).toBe(true);
    expect(m.e2e.on).toBe(true);
    expect(m.attest).toMatchObject({ on: false, detail: expect.stringContaining('自架') });
    expect(m.invite.detail).toContain('24 小時');
    expect(m.http.detail).toContain('不再提示');
    const pub2 = Object.fromEntries(effectiveProtections({ platform: 'web', level: 'standard', rule: { ...DEFAULT_HOUSEHOLD_RULE, trustedSelfHost: true, requireAttestation: true }, sync: pub }).map((x) => [x.key, x]));
    expect(pub2.attest.on).toBe(true);
    expect(pub2.web.on).toBe(false);
  });
});
