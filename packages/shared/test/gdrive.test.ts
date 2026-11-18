import { describe, expect, it } from 'vitest';
import { applyOp, emptyMaterialized, formatHlc, type Op } from '../src/oplog';
import { generateKey } from '../src/sync/crypto';
import { syncOnce } from '../src/sync/engine';
import { gdriveTransport, parseFolderId, prepareDriveFolder } from '../src/sync/gdriveTransport';

/** 記憶體版的 Google 雲端硬碟（只實作用到的 REST） */
function fakeDrive(folders: string[] = ['FOLDER_0123456789']) {
  const files = new Map<string, { name: string; parent: string | null; data: Uint8Array; mime: string }>();
  for (const f of folders) files.set(f, { name: '甜蜜的家同步', parent: null, data: new Uint8Array(), mime: 'application/vnd.google-apps.folder' });
  let n = 0;
  const calls: string[] = [];
  let expired = false;
  const fetchImpl = async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const auth = (init.headers as Record<string, string>)?.Authorization;
    calls.push(`${method} ${url.pathname}`);
    if (expired && auth !== 'Bearer fresh') return new Response('', { status: 401 });
    const id = url.pathname.split('/files/')[1];
    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      const parent = url.searchParams.get('q')!.match(/'(.+)' in parents/)![1];
      const all = [...files].filter(([, f]) => f.parent === parent).map(([fid, f]) => ({ id: fid, name: f.name }));
      // 分頁：每頁 5 筆
      const start = Number(url.searchParams.get('pageToken') ?? 0);
      const page = all.slice(start, start + 5);
      return Response.json({ files: page, nextPageToken: start + 5 < all.length ? String(start + 5) : undefined });
    }
    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const body = init.body as Uint8Array;
      const text = new TextDecoder('latin1').decode(body);
      const boundary = String((init.headers as Record<string, string>)['Content-Type']).split('boundary=')[1];
      const meta = JSON.parse(new TextDecoder().decode(body.slice(text.indexOf('{'), text.indexOf('}\r\n') + 1)));
      const start = text.indexOf('\r\n\r\n', text.indexOf('\r\n\r\n') + 4) + 4;
      const end = text.lastIndexOf(`\r\n--${boundary}--`);
      const fid = `f${++n}`;
      files.set(fid, { name: meta.name, parent: meta.parents[0], data: body.slice(start, end), mime: 'application/octet-stream' });
      return Response.json({ id: fid });
    }
    if (id && method === 'DELETE') { files.delete(id); return new Response(null, { status: 204 }); }
    if (id && method === 'GET') {
      const f = files.get(decodeURIComponent(id));
      if (!f) return new Response('', { status: 404 });
      if (url.searchParams.get('alt') === 'media') return new Response(f.data as unknown as BodyInit);
      return Response.json({ id, name: f.name, mimeType: f.mime });
    }
    return new Response('', { status: 400 });
  };
  return { files, calls, fetch: fetchImpl as typeof fetch, expire: () => { expired = true; } };
}

function device(name: string) {
  const ops: Op[] = [];
  const photos = new Map<string, Uint8Array>();
  let seq = 0;
  let ms = 1_700_000_000_000;
  const m = emptyMaterialized();
  return {
    m, photos,
    write(entity: string, entityId: string, kind: Op['kind'], fields?: Record<string, unknown>) {
      const o: Op = { id: `${name}-${++seq}`, device: name, seq, hlc: formatHlc({ ms: (ms += 10), counter: 0, device: name }), author: name, entity, entityId, kind, fields };
      ops.push(o);
      applyOp(m, o);
    },
    ctx(transport: ReturnType<typeof gdriveTransport>, key: string) {
      return {
        transport, key, device: name, batchSize: 3,
        localOps: async () => ops,
        receive: async (incoming: Op[]) => {
          const ids = new Set(ops.map((o) => o.id));
          const fresh = incoming.filter((o) => !ids.has(o.id));
          fresh.forEach((o) => { ops.push(o); applyOp(m, o); });
          return fresh.length;
        },
        photos: {
          referenced: async () => Object.values(m.entities.document ?? {}).map((d) => d.photo as string),
          readLocal: async (h: string) => photos.get(h) ?? null,
          writeLocal: async (h: string, d: Uint8Array) => void photos.set(h, d),
        },
      };
    },
  };
}
const token = async () => 'tok';
const folderId = 'FOLDER_0123456789';

describe('同步管道 A：Google 雲端硬碟', () => {
  it('從分享連結取出資料夾 id', () => {
    expect(parseFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn_-op?usp=sharing')).toBe('1AbCdEfGhIjKlMn_-op');
    expect(parseFolderId('https://drive.google.com/open?id=1AbCdEfGhIjKlMn')).toBe('1AbCdEfGhIjKlMn');
    expect(parseFolderId('不是連結')).toBeNull();
  });

  it('準備資料夾：空資料夾寫入家庭標記；別的家庭的資料夾拒絕', async () => {
    const d = fakeDrive();
    expect(await prepareDriveFolder({ folderId, householdId: 'h1', getToken: token }, d.fetch)).toEqual({ name: '甜蜜的家同步', created: true });
    expect(await prepareDriveFolder({ folderId, householdId: 'h1', getToken: token }, d.fetch)).toMatchObject({ created: false });
    await expect(prepareDriveFolder({ folderId, householdId: 'h2', getToken: token }, d.fetch)).rejects.toThrow('另一個家庭');
    await expect(prepareDriveFolder({ folderId: 'NOPE_0123456789', householdId: 'h1', getToken: token }, d.fetch)).rejects.toThrow('找不到同步資料夾');
  });

  it('兩台裝置經雲端硬碟同步：分批、只拉缺少的、照片加密、檔案寫完不再修改', async () => {
    const drive = fakeDrive();
    const key = generateKey();
    const cfg = { folderId, householdId: 'h1', getToken: token };
    const ta = gdriveTransport(cfg, drive.fetch, 0);
    const tb = gdriveTransport(cfg, drive.fetch, 0);
    const a = device('dev-aaaaaaaa');
    const b = device('dev-bbbbbbbb');
    a.write('item', 'x', 'create', { name: '衛生紙', baseUnit: '包' });
    for (let i = 0; i < 6; i++) a.write('transaction', `t${i}`, 'create', { itemId: 'x', quantityBase: 1 });
    a.write('document', 'd1', 'create', { assetId: 'a', type: 'Receipt', photo: 'f'.repeat(64) });
    a.photos.set('f'.repeat(64), new Uint8Array([1, 2, 3, 4]));

    expect(await syncOnce(a.ctx(ta, key))).toMatchObject({ pushed: 8, pulled: 0, photosUp: 1 });
    expect(await ta.vector()).toEqual({ 'dev-aaaaaaaa': 8 });
    const names = [...drive.files.values()].map((f) => f.name).filter((x) => x.startsWith('b.')).sort();
    expect(names).toEqual(['b.dev-aaaaaaaa.000000001.000000003.json', 'b.dev-aaaaaaaa.000000004.000000006.json', 'b.dev-aaaaaaaa.000000007.000000008.json']);
    // 雲端硬碟上看不到明文
    for (const f of drive.files.values()) expect(new TextDecoder().decode(f.data)).not.toContain('衛生紙');

    b.write('item', 'x', 'patch', { note: '放儲藏室' });
    expect(await syncOnce(b.ctx(tb, key))).toMatchObject({ pulled: 8, pushed: 1, photosDown: 1 });
    expect(b.photos.get('f'.repeat(64))).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(await syncOnce(a.ctx(ta, key))).toMatchObject({ pulled: 1, pushed: 0 });
    expect(a.m.entities.item.x).toMatchObject({ name: '衛生紙', note: '放儲藏室' });
    expect(await syncOnce(a.ctx(ta, key))).toMatchObject({ pulled: 0, pushed: 0, photosUp: 0 });
    // 沒有任何檔案被覆寫：只有新增（POST），沒有 PATCH/PUT
    expect(drive.calls.some((c) => c.startsWith('PATCH') || c.startsWith('PUT'))).toBe(false);
  });

  it('上次上傳中斷後重送不會產生重複檔案', async () => {
    const drive = fakeDrive();
    const key = generateKey();
    const t = gdriveTransport({ folderId, householdId: 'h1', getToken: token }, drive.fetch, 0);
    const a = device('dev-aaaaaaaa');
    a.write('item', 'x', 'create', { name: 'x' });
    const env = { device: 'dev-aaaaaaaa', fromSeq: 1, toSeq: 1, data: 'sealed' };
    await t.push([env]);
    await t.push([env]);
    expect([...drive.files.values()].filter((f) => f.name.startsWith('b.'))).toHaveLength(1);
    void key;
  });

  it('權杖過期時更新一次再重試', async () => {
    const drive = fakeDrive();
    drive.expire();
    const forced: boolean[] = [];
    const t = gdriveTransport({ folderId, householdId: 'h1', getToken: async (force) => { forced.push(!!force); return force ? 'fresh' : 'stale'; } }, drive.fetch, 0);
    expect(await t.vector()).toEqual({});
    expect(forced).toEqual([false, true]);
    const t2 = gdriveTransport({ folderId, householdId: 'h1', getToken: async () => 'stale' }, drive.fetch, 0);
    await expect(t2.vector()).rejects.toThrow('Google 登入已過期');
  });

  it('快照取涵蓋最多的一份；同一台裝置只保留最新', async () => {
    const drive = fakeDrive();
    const t = gdriveTransport({ folderId, householdId: 'h1', getToken: token }, drive.fetch, 0);
    await t.putSnapshot!({ vector: { a: 10 }, epoch: 1, data: 'old' });
    await t.putSnapshot!({ vector: { a: 20, b: 5 }, epoch: 1, data: 'new' });
    await t.putSnapshot!({ vector: { b: 7 }, epoch: 1, data: 'other' });
    expect((await t.getSnapshot!())!.data).toBe('new');
    expect([...drive.files.values()].filter((f) => f.name.startsWith('s.')).map((f) => f.name).sort()).toEqual(['s.000000000007.b.json', 's.000000000025.a.json']);
  });
});
