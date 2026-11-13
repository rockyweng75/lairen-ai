import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { auth, createApp, register, resetDatabase } from './helpers';

let app: INestApplication;
let url: string;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  await resetDatabase();
  ({ app, url } = await createApp());
});
afterAll(async () => {
  await app.close();
});

/** 建立「管理者＋一位成員」的家庭 */
async function familyOfTwo() {
  const admin = await register(app, '爸爸');
  const member = await register(app, '媽媽');
  const hid = randomUUID();
  await http().post('/households').set(auth(admin.accessToken)).send({ id: hid, name: '翁家' }).expect(201);
  const inv = await http().post('/invitations').set(auth(admin.accessToken)).send({}).expect(201);
  await http().post(`/invitations/${inv.body.code}/accept`).set(auth(member.accessToken)).send({}).expect(200);
  return { admin, member, hid };
}

describe('認證', () => {
  it('註冊、登入、refresh 輪替', async () => {
    const u = await register(app);
    expect(u.accessToken).toBeTruthy();
    await http().post('/auth/login').send({ email: u.user.email, password: 'wrong-pass' }).expect(401);
    const login = await http().post('/auth/login').send({ email: u.user.email, password: 'password123' }).expect(200);
    const r1 = await http().post('/auth/refresh').send({ refreshToken: login.body.refreshToken }).expect(200);
    await http().post('/auth/refresh').send({ refreshToken: login.body.refreshToken }).expect(401);
    await http().get('/auth/me').set(auth(r1.body.accessToken)).expect(200);
  });

  it('重複 Email 回傳欄位錯誤（RFC 7807）', async () => {
    const u = await register(app);
    const res = await http().post('/auth/register').send({ email: u.user.email, password: 'password123', displayName: 'x' }).expect(409);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body.errors.email[0]).toBe('這個 Email 已經註冊過了');
  });

  it('驗證錯誤依欄位回傳中文訊息', async () => {
    const res = await http().post('/auth/register').send({ email: 'bad', password: '1' }).expect(400);
    expect(res.body).toMatchObject({ status: 400, title: '輸入資料有誤' });
    expect(res.body.errors.password).toEqual(['密碼至少 8 碼']);
  });

  it('未登入回 401', async () => {
    await http().get('/households/current').expect(401);
  });
});

describe('家庭', () => {
  it('建立家庭會一併建立管理者與模組預設', async () => {
    const u = await register(app);
    expect((await http().get('/households/current').set(auth(u.accessToken))).body).toEqual({ household: null });
    const id = randomUUID();
    const res = await http().post('/households').set(auth(u.accessToken)).send({ id, name: '我的家', modules: ['ledger'] }).expect(201);
    expect(res.body).toEqual({ id, name: '我的家', role: 'Admin' });
    const mods = (await http().get('/modules').set(auth(u.accessToken))).body;
    const enabled = mods.filter((m: { isEnabled: boolean }) => m.isEnabled).map((m: { key: string }) => m.key);
    expect(enabled).toEqual(['inventory', 'ledger']);
    await http().post('/households').set(auth(u.accessToken)).send({ name: '第二個家' }).expect(409);
  });

  it('只有管理者能改名', async () => {
    const { admin, member, hid } = await familyOfTwo();
    await http().patch(`/households/${hid}`).set(auth(member.accessToken)).send({ name: 'X' }).expect(403);
    await http().patch(`/households/${hid}`).set(auth(admin.accessToken)).send({ name: '新名字' }).expect(200);
  });
});

describe('邀請', () => {
  it('預覽、單次使用、重新產生後舊碼失效、撤銷', async () => {
    const admin = await register(app);
    await http().post('/households').set(auth(admin.accessToken)).send({ name: '王家' }).expect(201);
    const first = (await http().post('/invitations').set(auth(admin.accessToken)).send({})).body;
    expect(first.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    const second = (await http().post('/invitations').set(auth(admin.accessToken)).send({ role: 'Admin' })).body;
    const old = await http().get(`/invitations/${first.code}`).set(auth(admin.accessToken)).expect(410);
    expect(old.body.title).toBe('這組邀請碼已被撤銷');

    const preview = await http().get(`/invitations/${second.code.toLowerCase()}`).set(auth(admin.accessToken)).expect(200);
    expect(preview.body).toMatchObject({ householdName: '王家', role: 'Admin' });

    const joiner = await register(app);
    const accepted = await http().post(`/invitations/${second.code}/accept`).set(auth(joiner.accessToken)).send({ displayName: '小王' }).expect(200);
    expect(accepted.body.household).toMatchObject({ name: '王家', role: 'Admin' });
    const another = await register(app);
    expect((await http().post(`/invitations/${second.code}/accept`).set(auth(another.accessToken)).send({}).expect(410)).body.title).toBe(
      '這組邀請碼已經使用過了',
    );

    const third = (await http().post('/invitations').set(auth(admin.accessToken)).send({})).body;
    await http().delete(`/invitations/${third.id}`).set(auth(admin.accessToken)).expect(204);
    await http().get(`/invitations/${third.code}`).set(auth(admin.accessToken)).expect(410);
  });

  it('格式錯誤與找不到', async () => {
    const u = await register(app);
    await http().get('/invitations/ABC0O1').set(auth(u.accessToken)).expect(400);
    await http().get('/invitations/ZZZZZZ').set(auth(u.accessToken)).expect(404);
  });

  it('一般成員不能產生邀請碼', async () => {
    const { member } = await familyOfTwo();
    await http().post('/invitations').set(auth(member.accessToken)).send({}).expect(403);
  });
});

describe('成員：至少一位管理者', () => {
  it('唯一管理者不能降級或離開；指定新管理者後可以', async () => {
    const { admin, member } = await familyOfTwo();
    const members = (await http().get('/members').set(auth(admin.accessToken))).body;
    const me = members.find((m: { isMe: boolean }) => m.isMe);
    const other = members.find((m: { isMe: boolean }) => !m.isMe);
    expect((await http().patch(`/members/${me.id}`).set(auth(admin.accessToken)).send({ role: 'Member' }).expect(409)).body.title).toBe(
      '家庭至少要有一位管理者',
    );
    await http().post('/members/leave').set(auth(admin.accessToken)).expect(409);
    await http().patch(`/members/${other.id}`).set(auth(member.accessToken)).send({ role: 'Admin' }).expect(403);
    await http().patch(`/members/${other.id}`).set(auth(admin.accessToken)).send({ role: 'Admin' }).expect(200);
    await http().post('/members/leave').set(auth(admin.accessToken)).expect(204);
    expect((await http().get('/households/current').set(auth(admin.accessToken))).body.household).toBeNull();
  });

  it('移除成員可在 10 分鐘內復原', async () => {
    const { admin, member } = await familyOfTwo();
    const other = (await http().get('/members').set(auth(admin.accessToken))).body.find((m: { isMe: boolean }) => !m.isMe);
    await http().delete(`/members/${other.id}`).set(auth(admin.accessToken)).expect(204);
    expect((await http().get('/households/current').set(auth(member.accessToken))).body.household).toBeNull();
    await http().post(`/members/${other.id}/restore`).set(auth(admin.accessToken)).expect(204);
    expect((await http().get('/households/current').set(auth(member.accessToken))).body.household).not.toBeNull();
  });
});

describe('模組', () => {
  it('居家倉管不可停用；停用再啟用後狀態保留', async () => {
    const { admin, member } = await familyOfTwo();
    expect((await http().put('/modules/inventory').set(auth(admin.accessToken)).send({ isEnabled: false }).expect(400)).body.title).toBe(
      '居家倉管是核心模組，不能停用',
    );
    await http().put('/modules/smarthome').set(auth(admin.accessToken)).send({ isEnabled: true }).expect(400);
    await http().put('/modules/vehicle').set(auth(member.accessToken)).send({ isEnabled: true }).expect(403);
    await http().put('/modules/vehicle').set(auth(admin.accessToken)).send({ isEnabled: true }).expect(200);
    const mods = (await http().get('/modules').set(auth(member.accessToken))).body;
    expect(mods.find((m: { key: string }) => m.key === 'vehicle').isEnabled).toBe(true);
  });
});

describe('同步', () => {
  it('增量同步依家庭過濾，含軟刪除', async () => {
    const { admin, member } = await familyOfTwo();
    const outsider = await register(app);
    await http().post('/households').set(auth(outsider.accessToken)).send({ name: '別人家' }).expect(201);

    const full = (await http().get('/sync').set(auth(member.accessToken)).expect(200)).body;
    expect(full.changes.household).toHaveLength(1);
    expect(full.changes.membership).toHaveLength(2);
    expect(full.changes.invitation).toHaveLength(0); // 一般成員看不到邀請碼
    await new Promise((r) => setTimeout(r, 30));
    const cursor = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 30));
    await http().put('/modules/plans').set(auth(admin.accessToken)).send({ isEnabled: false }).expect(200);
    const inc = (await http().get(`/sync?since=${encodeURIComponent(cursor)}`).set(auth(member.accessToken))).body;
    expect(inc.changes.module).toEqual([expect.objectContaining({ key: 'plans', isEnabled: false })]);
    expect(inc.changes.household).toHaveLength(0);
    await http().get('/sync?since=not-a-date').set(auth(member.accessToken)).expect(400);
  });

  it('另一位家人的變更在 3 秒內收到即時通知', async () => {
    const { admin, member, hid } = await familyOfTwo();
    const socket: Socket = io(`${url.replace('[::1]', '127.0.0.1')}/household`, { auth: { token: member.accessToken }, transports: ['websocket'] });
    await new Promise<void>((resolve, reject) => {
      socket.on('ready', () => resolve());
      socket.on('connect_error', reject);
    });
    const started = Date.now();
    const got = new Promise<{ entity: string; id: string }>((resolve) => socket.on('changed', resolve));
    await http().patch(`/households/${hid}`).set(auth(admin.accessToken)).send({ name: '翁家（新）' }).expect(200);
    const evt = await got;
    expect(evt).toEqual({ entity: 'household', id: hid });
    expect(Date.now() - started).toBeLessThan(3000);
    socket.close();
  });

  it('無效 token 的連線會被拒絕', async () => {
    const socket = io(`${url.replace('[::1]', '127.0.0.1')}/household`, { auth: { token: 'nope' }, transports: ['websocket'] });
    await new Promise<void>((resolve) => socket.on('unauthorized', () => resolve()));
    socket.close();
  });
});
