import { describe, expect, it } from 'vitest';
import { webcrypto } from 'crypto';
import { decodeInvite, encodeInvite, fromBase64Url, generateKey, localVector, openJson, sealJson, toBase64Url, type Op } from '../src';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

describe('家庭金鑰加密', () => {
  it('base64url 往返', () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const b = webcrypto.getRandomValues(new Uint8Array(n));
      expect(fromBase64Url(toBase64Url(b))).toEqual(b);
    }
  });
  it('加密後看不到明文；同金鑰可解；不同金鑰解不開', () => {
    const key = generateKey();
    const sealed = sealJson(key, { name: '衛生紙' });
    expect(sealed).not.toContain('衛生紙');
    expect(openJson(key, sealed)).toEqual({ name: '衛生紙' });
    expect(() => openJson(generateKey(), sealed)).toThrow();
    expect(sealJson(key, { a: 1 })).not.toBe(sealJson(key, { a: 1 })); // 每次 nonce 不同
  });
});

describe('邀請碼', () => {
  it('編碼與解碼；可從連結或文字中取出', () => {
    const p = { v: 1 as const, householdId: 'h1', name: '甜蜜的家', key: generateKey(), sync: { kind: 'relay' as const, url: 'http://192.168.1.10:8787', token: 't'.repeat(24) } };
    const code = encodeInvite(p);
    expect(decodeInvite(code)).toEqual(p);
    expect(decodeInvite(`請掃描或貼上：${code} 謝謝`)).toEqual(p);
    expect(decodeInvite('亂打的字')).toBeNull();
  });
});

describe('版本向量', () => {
  it('只計算連續的流水號', () => {
    const op = (device: string, seq: number) => ({ id: `${device}${seq}`, device, seq } as Op);
    expect(localVector([op('A', 1), op('A', 2), op('A', 4), op('B', 2)])).toEqual({ A: 2, B: 0 });
  });
});

import { generateDeviceKeyPair, unwrapGrant, wrapGrant } from '../src';

describe('換金鑰：包裝給裝置', () => {
  it('只有收件裝置解得開；被移除的人解不開', () => {
    const admin = generateDeviceKeyPair();
    const mom = generateDeviceKeyPair();
    const removed = generateDeviceKeyPair();
    const grant = { epoch: 2, key: generateKey(), sync: { kind: 'relay' as const, url: 'http://x', token: 'new-token-xxxxxxxxxx' } };
    const w = wrapGrant(admin.privateKey, mom.publicKey, grant);
    expect(unwrapGrant(mom.privateKey, admin.publicKey, w)).toEqual(grant);
    expect(() => unwrapGrant(removed.privateKey, admin.publicKey, w)).toThrow();
  });
});
