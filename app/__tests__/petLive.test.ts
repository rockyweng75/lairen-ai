import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { PET_FACES, PET_FACE_MOTIONS, PET_HABITS } from '@home/shared';
import { petArtSender, petLiveArt } from '../src/modules/pet/components/stage';

/* 現畫的寵物（pet-stage/live.js）：公開的只有播放器、對照表和接法；繪圖核心與動物資料是私有的，不在這個 repo */
const root = path.resolve(__dirname, '..'), read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const player = require('../pet-stage/player.js') as { lookFrom(app: string, parts: object): { who: string }; motionFrom(app: string, who: string, name: string): string | undefined; files(who: string): string[]; info(spec: object): unknown };
type Want = { list: string[]; now?: boolean; fit?: number; hold?: number };
const live = require('../pet-stage/live.js') as { petLiveWant(s: object): Want; petLiveKeep(act: object): boolean; PET_LIVE_ALIAS: Record<string, string[]>; PET_LIVE_REST: Record<string, string[]>; PET_LIVE_APP: string };
/** 每種動物都有、直接叫得到的現畫動作 */
const COMMON = ['idle', 'sit', 'walk'];
const habits = PET_HABITS.map(([h]) => h as string), whoOf = (habit: string) => player.lookFrom(live.PET_LIVE_APP, { habit }).who;

describe('現畫的寵物', () => {
  it('繪圖核心與動物資料沒有進這個公開的 repo', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: path.resolve(root, '..'), encoding: 'utf8' }).split('\n');
    expect(files.filter((f) => /pet-art\/|petLiveArt\.json/.test(f))).toEqual([]);
    const add = ['codeArt', '.add('].join('');
    for (const f of files.filter((x) => /^app\/.*\.(js|ts|tsx|json|html)$/.test(x) && fs.existsSync(path.resolve(root, '..', x)))) expect([f, new RegExp(`${add.replace(/[.(]/g, '\\$&')}["']`).test(fs.readFileSync(path.resolve(root, '..', f), 'utf8'))]).toEqual([f, false]);
  });
  it('固定 code-art 的版本：建置時照這個 commit 取', () => { expect(JSON.parse(read('pet-stage/art-ref.json')).ref).toMatch(/^[0-9a-f]{40}$/); });
  it('App 的 12 種動物都對得到，也知道各要哪些檔', () => { for (const h of habits) expect([h, player.files(whoOf(h)).length >= 2]).toEqual([h, true]); });
  it('沒有繪圖核心時會說缺檔（舞台改用 SVG），不會畫錯', () => { expect(() => player.info({ who: whoOf('cat') })).toThrow(); });

  it('舞台的每個動作，每種動物都有對到的動作', () => {
    const engine = read('pet-stage/engine.js'), names = [...new Set([...PET_FACES.flatMap((f) => PET_FACE_MOTIONS[f].map(([n]) => n)), ...Object.keys(live.PET_LIVE_ALIAS), 'pat', 'tickle', 'five', 'feed', 'bath', 'ball', 'walk', 'run'])];
    expect(engine).toContain('petLiveWant(');
    for (const h of habits) for (const n of names) {
      const { list } = live.petLiveWant({ act: { n, d: 2 } }), found = list.slice(0, -1).some((k) => COMMON.includes(k) || player.motionFrom(live.PET_LIVE_APP, whoOf(h), k));
      expect([h, n, found]).toEqual([h, n, true]);
    }
  });
  it('沒在做事：照狀態換姿勢，睡覺和病倒躺著', () => {
    expect(live.petLiveWant({ sleeping: true }).list).toEqual(['sleep']);
    expect(live.petLiveWant({ face: 'down', turn: 3 }).list[0]).toBe('sleep');
    expect(new Set([0, 1, 2, 3].map((turn) => live.petLiveWant({ turn }).list[0])).size).toBeGreaterThan(1);
  });
  it('互動：擊掌舉著手等，拍到才放下；食物走過去才吃；小遊戲只走和看', () => {
    expect(live.petLiveWant({ act: { n: 'five', g: { ph: 'wait' } } })).toMatchObject({ hold: 0.5 });
    expect(live.petLiveWant({ act: { n: 'five', g: { ph: 'hit' } } }).hold).toBeUndefined();
    expect(live.petLiveWant({ act: { n: 'feed', g: { walking: true } } }).list[0]).toBe('walk');
    expect(live.petLiveWant({ act: { n: 'feed', g: { b: 3, ct: 1 } }, t: 9 }).list[0]).toBe('feed');
    expect(live.petLiveWant({ game: 'catch', moving: true }).list).toEqual(['walk']);
  });
  it('傢俱：照 code-art 的規範；會飛的用飛的上去，彈跳床一輪一下', () => {
    const fu = { fx: 'bounce' }, act = { n: 'furn', fk: 'trampoline', fu, d: 5, tr: { ent: 0.5, ext: 0.5 } };
    expect(live.petLiveWant({ act, plan: 'jump' })).toMatchObject({ list: ['jump', 'idle'], fit: 1 });
    expect(live.petLiveWant({ act: { ...act, jump: { fly: true } } }).list[0]).toBe('fly');
    expect(live.petLiveWant({ act: { ...act, fk: 'slide', fu: { fx: 'slide' } }, p: 0.1, flies: true }).list[0]).toBe('fly');
  });
  it('只有圖裡沒有的動態才保留舞台算的跳與轉', () => {
    expect(live.petLiveKeep({ n: 'jump' })).toBe(true); expect(live.petLiveKeep({ n: 'ball', g: { ph: 'pounce' } })).toBe(true); expect(live.petLiveKeep({ n: 'pat', g: {} })).toBe(false);
  });

  it('繪圖程式：照順序接起來，沒有就是空的', () => {
    const art = { files: { core: 'A', cats: 'B' }, of: { cat: ['core', 'cats'] } };
    expect(petLiveArt('cat', art)).toBe('A\nB'); expect(petLiveArt('dog', art)).toBe(''); expect(petLiveArt('toString', art)).toBe('');
  });
  it('換動物時才跟著送繪圖程式，送過的不再送', () => {
    const send = petArtSender('cat', { files: { core: 'A' }, of: { cat: ['core'], dog: ['core'] } }), up = (habit: string) => ({ type: 'update', parts: { habit } }) as never;
    expect(send(up('cat'))).not.toHaveProperty('art'); expect(send(up('dog'))).toMatchObject({ art: 'A' }); expect(send(up('dog'))).not.toHaveProperty('art'); expect(send({ type: 'cancel' } as never)).toEqual({ type: 'cancel' });
  });
});
