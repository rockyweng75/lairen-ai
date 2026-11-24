// 網頁版本機資料讀取（#56 之後 localStorage 是密文、機密在 IndexedDB）：
// 在頁面裡用 App 自己的不可匯出金鑰解密（同網域腳本可以叫用金鑰，但拿不到金鑰本身；正是 docs/security.md 記的限制）。
// readLocal(page) → { data: {鍵: 明文}, secrets: {鍵: 明文}, raw: {鍵: localStorage 原始值}, rawSecrets: {鍵: IndexedDB 原始值} }
async function readLocal(page) {
  return page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('home-vault', 1); r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onupgradeneeded = () => { for (const s of ['meta', 'secrets']) r.result.createObjectStore(s); }; });
    const req = (store, fn) => new Promise((res) => { const q = fn(db.transaction(store).objectStore(store)); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); });
    const dek = db ? await req('meta', (s) => s.get('dek')) : null;
    const b64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
    const open = async (v, aad) => {
      if (typeof v !== 'string' || !v.startsWith('enc1:')) return v ?? null;
      if (!dek) return null;
      const body = b64(v.split(':')[2]);
      try {
        if (dek.key) return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: body.slice(0, 12), additionalData: new TextEncoder().encode(aad) }, dek.key, body.slice(12)));
        const key = await crypto.subtle.importKey('raw', dek.raw, 'AES-GCM', false, ['decrypt']);
        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: body.slice(0, 12), additionalData: new TextEncoder().encode(aad) }, key, body.slice(12)));
      } catch { return null; }
    };
    const raw = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]));
    const data = {};
    for (const [k, v] of Object.entries(raw)) data[k] = await open(v, `d:${k}`);
    const rawSecrets = {};
    if (db) {
      const keys = await req('secrets', (s) => s.getAllKeys());
      for (const k of keys ?? []) rawSecrets[k] = await req('secrets', (s) => s.get(k));
    }
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('vault.')) rawSecrets[k.slice(6)] = sessionStorage.getItem(k);
    const secrets = {};
    for (const [k, v] of Object.entries(rawSecrets)) secrets[k] = await open(v, `s:${k}`);
    return { data, secrets, raw, rawSecrets };
  });
}

const json = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

/** profile（非機密部分＋加密區的裝置金鑰；舊版明文也認得） */
async function profileOf(page) {
  const l = await readLocal(page);
  const p = json(l.data.profile) ?? {};
  const keys = json(l.secrets['device.keys']);
  const personalKey = json(l.secrets['device.personalKey']);
  return { ...p, ...(keys ? { keys } : {}), ...(personalKey ? { personalKey } : {}) };
}

/** 目前家庭的 household.<id> 機密 */
async function secretOf(page) {
  const l = await readLocal(page);
  const k = Object.keys(l.secrets).find((x) => x.startsWith('household.')) ?? Object.keys(l.data).find((x) => x.startsWith('household.'));
  return k ? json(l.secrets[k] ?? l.data[k]) : null;
}

module.exports = { readLocal, profileOf, secretOf };
