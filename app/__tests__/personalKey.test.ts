import { webcrypto } from 'crypto';
import { applyOp, emptyMaterialized, generateDeviceKeyPair, generateKey, generatePairingToken, HlcClock, openJson, pairingProof, planPersonalKeyGrants, receivePersonalKey, sealJson, type DeviceClaim, type Op, type PersonalKeyGrant } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { liveRows, type SyncState } from '../src/data/sync';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

const H = 'h1';
const NOW = Date.parse('2026-11-17T02:00:00Z');

/** 全家共用的一份變更紀錄（模擬同步後每台裝置看到的資料），並保留送出的紀錄供檢查 */
function log() {
  const m = emptyMaterialized();
  const sent: Op[] = [];
  let seq = 0;
  let t = NOW;
  const clock = new HlcClock('x', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    sent,
    run(mu: Mutation, device: string, author: string) {
      mu.ops.forEach((o, i) => { const op = { ...o, id: `${device}-${seq}-${i}`, device, seq: ++seq, hlc: clock.tick(), author } as Op; sent.push(op); applyOp(m, op); });
    },
  };
}

describe('個人帳金鑰轉交（變更紀錄）', () => {
  it('爸爸的平板經配對後解得開爸爸的個人帳；媽媽解不開；紀錄裡沒有金鑰明文', () => {
    const l = log();
    const phone = generateDeviceKeyPair();
    const tablet = generateDeviceKeyPair();
    const momPhone = generateDeviceKeyPair();
    const personalKey = generateKey();
    const entry = mutations.addEntry({ type: 'Expense', amount: 150, date: '2026-11-17', category: 'dining', paymentMethod: 'Cash', note: '咖啡', source: 'Manual', sourceRefId: null }, 'dad', (f) => sealJson(personalKey, f));
    if (typeof entry === 'string') throw new Error(entry);
    l.run(entry, 'dad-phone', 'dad');

    // 平板加入：登記公鑰＋配對碼證明
    const token = generatePairingToken(NOW);
    const claim: DeviceClaim = { member: 'dad', deviceId: 'dad-tablet', publicKey: tablet.publicKey, proof: pairingProof(token.token, { householdId: H, member: 'dad', deviceId: 'dad-tablet', publicKey: tablet.publicKey }) };
    l.run(mutations.deviceClaim(claim), 'dad-tablet', 'dad');
    // 媽媽也偷登記一台到爸爸名下（沒有配對碼）
    l.run(mutations.deviceClaim({ member: 'dad', deviceId: 'mom-phone', publicKey: momPhone.publicKey, proof: 'AAAA' }), 'mom-phone', 'mom');

    // 手機同步到登記：只為通過驗證的平板封裝
    const plan = planPersonalKeyGrants({ householdId: H, member: 'dad', myDeviceId: 'dad-phone', personalKey, claims: liveRows<DeviceClaim & { id: string }>(l.s, 'deviceClaim'), grants: liveRows<PersonalKeyGrant & { id: string }>(l.s, 'personalKeyGrant'), tokens: [token], now: NOW });
    expect(plan.grants.map((g) => g.recipient)).toEqual(['dad-tablet']);
    l.run(mutations.personalKeyGrants(plan.grants), 'dad-phone', 'dad');

    const grants = liveRows<PersonalKeyGrant & { id: string }>(l.s, 'personalKeyGrant');
    const sealed = (liveRows<{ sealed: string }>(l.s, 'ledgerEntry')[0]).sealed;
    const tabletKey = receivePersonalKey({ householdId: H, member: 'dad', deviceId: 'dad-tablet', privateKey: tablet.privateKey, grants });
    expect(openJson<{ note: string }>(tabletKey!, sealed).note).toBe('咖啡');
    expect(receivePersonalKey({ householdId: H, member: 'mom', deviceId: 'mom-phone', privateKey: momPhone.privateKey, grants })).toBeNull();
    expect(receivePersonalKey({ householdId: H, member: 'dad', deviceId: 'mom-phone', privateKey: momPhone.privateKey, grants })).toBeNull();

    const wire = JSON.stringify(l.sent);
    expect(wire).not.toContain(personalKey);
    expect(wire).not.toContain(token.token);
    expect(wire).not.toContain('咖啡');
  });
});
