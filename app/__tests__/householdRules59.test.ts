import { readFileSync } from 'fs';
import * as path from 'path';
import { countdownText, HOUSEHOLD_RULE_ID } from '@home/shared';
import { mutations } from '../src/data/mutations';
import { attestationRevocations, householdDeviceTrust, householdRuleChange, householdRuleOf, readSelfHostMark, writeSelfHostMark } from '../src/data/householdRules';
import { levelProblem } from '../src/data/secrets';
import { persist } from '../src/data/persist';

const F = JSON.parse(readFileSync(path.join(__dirname, '../../packages/shared/test/fixtures/attestation/chains.json'), 'utf8'));
const row = (id: string, fields: Record<string, unknown>) => ({ id, isDeleted: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', createdBy: 'm1', ...fields });

describe('家庭規則（#59，App 端）', () => {
  it('任一成員可設；信任的自架環境只有這台是自架才能開；寫進變更紀錄並記下誰改的', () => {
    const s = { entities: { member: { m1: row('m1', { displayName: '爸爸' }) } } } as never;
    expect(mutations.setHouseholdRule(s, { requireAttestation: true }, null, { selfHost: true })).toMatch('加入家庭');
    expect(mutations.setHouseholdRule(s, { trustedSelfHost: true }, 'm1', { selfHost: false })).toMatch('私有網段');
    const m = mutations.setHouseholdRule(s, { requireAttestation: true }, 'm1', { selfHost: false });
    if (typeof m === 'string') throw new Error(m);
    expect(m.label).toBe('開啟「新裝置需要硬體證明」');
    expect(m.ops[0]).toMatchObject({ entity: 'householdRule', entityId: HOUSEHOLD_RULE_ID, kind: 'create', fields: { requireAttestation: true, trustedSelfHost: false, allowUnverified: [], changedBy: 'm1' } });
    const s2 = { entities: { member: { m1: row('m1', { displayName: '爸爸' }) }, householdRule: { security: row('security', { requireAttestation: true, changedBy: 'm1' }) } } } as never;
    expect(householdRuleOf(s2).requireAttestation).toBe(true);
    expect(householdRuleChange(s2)).toEqual({ by: '爸爸', at: '2026-12-02T00:00:00Z' });
    const off = mutations.setHouseholdRule(s2, { trustedSelfHost: false }, 'm1', { selfHost: false, reason: '同步網址不是私有網段，自動關閉「信任的自架環境」' });
    if (typeof off === 'string') throw new Error(off);
    expect(off.ops[0].kind).toBe('patch');
    expect(off.label).toContain('自動關閉');
    // 同步網址不進紀錄
    expect(JSON.stringify(off.ops)).not.toMatch(/http|token/);
  });

  it('「基本」等級：公網中繼不能選，私有網段或標記為自架可以', () => {
    expect(levelProblem('basic', { platform: 'native', sync: 'relay', selfHost: false })).toMatch('私有網段');
    expect(levelProblem('basic', { platform: 'native', sync: 'relay', selfHost: true })).toBeNull();
    expect(levelProblem('basic', { platform: 'native', sync: null, selfHost: false })).toBeNull();
  });

  it('全家裝置的硬體證明狀態（用錄好的樣本，測試根）', () => {
    const s = {
      entities: {
        member: { dad: row('dad', { devices: { [F.deviceId]: F.devicePub, 'tablet-0001': 'x' } }) },
        deviceIdentity: { [F.deviceId]: row(F.deviceId, { member: 'dad', deviceId: F.deviceId, devicePub: F.devicePub, sign: F.hardware.publicKey, agree: F.strongbox.publicKey, hw: true, at: '', sig: 'x', strongBox: null, attest: { sign: F.hardware.chain, agree: F.strongbox.chain } }) },
      },
    } as never;
    // 自簽不對的身分紀錄不採用 → 兩台都未驗證
    const t = householdDeviceTrust(s, F.householdId, undefined, { roots: [F.root] });
    expect(t.map((x) => x.status)).toEqual(['unverified', 'unverified']);
  });

  it('撤銷清單：有網路時下載並快取 24 小時；離線用舊快取', async () => {
    await persist.write('attest.status', null);
    let calls = 0;
    const f = (async () => { calls++; return new Response(JSON.stringify({ entries: { '2001': { status: 'REVOKED' } } }), { status: 200 }); }) as unknown as typeof fetch;
    expect([...(await attestationRevocations(f, 1000))]).toEqual(['2001']);
    expect([...(await attestationRevocations(f, 2000))]).toEqual(['2001']);
    expect(calls).toBe(1);
    const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect([...(await attestationRevocations(offline, 1000 + 25 * 3600_000))]).toEqual(['2001']);
  });

  it('標記為自架只存在這台；倒數超過一小時改成小時', async () => {
    await writeSelfHostMark('h1', true);
    expect(await readSelfHostMark('h1')).toBe(true);
    await writeSelfHostMark('h1', false);
    expect(await readSelfHostMark('h1')).toBe(false);
    expect(countdownText(23 * 3600_000 + 59 * 60_000)).toBe('23 小時 59 分');
    expect(countdownText(14 * 60_000 + 5000)).toBe('14:05');
  });
});
