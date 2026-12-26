import { checkPet, checkPetBuy, normalizePetOwned, petPropPrice, PET_PROPS, checkPetLock, checkPetWalk, normalizePet, PET_CARE_DAILY_CAP, PET_CARE_KINDS, PET_FOODS, petDays, type PetCareKind, type PetFam, type PetParts, type PetScene } from '@home/shared';
import { create, del, patch, uuid, type Mutation } from '../../data/mutationKit';
import { getRow, type SyncState } from '../../data/sync';
import { petCares, petViews, petVitalsOf, taipeiDate, type PetRow } from './data';

/**
 * 電子寵物的寫入（issue 147；issue 249 從 data/mutations.ts 搬來）。
 * 每人一隻（id＝成員 id），存名字、部位、背景、領養時間；等級與生理狀態都推算、不存。
 * 只寫自己宣告的資料表：pet、petCare、petMemorial、petWalk（@home/shared MODULE_REGISTRY）。
 */
export const petMutations = {
  /**
   * 領養或修改自己的寵物；level＝目前推算的等級（未解鎖的選項不能選）。
   * 領養後種類、名字、天生外型鎖定，只能換配件、特徵與背景；寵物過世後可以重新領養（舊的寫進紀念冊、等級從頭）。
   */
  savePet(s: SyncState, me: string | null, input: { name: string; parts: PetParts; scene: PetScene }, level: number, nowIso: string = new Date().toISOString()): Mutation | string {
    if (!me) return '請先加入家庭';
    if (!getRow(s, 'member', me)) return '找不到你的成員資料';
    const prev = getRow<PetRow>(s, 'pet', me);
    // 兌換過的擺設可以用（重新領養時清空，所以過世後不算）
    const alive = prev && !prev.isDeleted && petVitalsOf(s, me, nowIso)?.phase !== 'dead';
    const err = checkPet(input, level, alive ? normalizePetOwned(prev.owned) : undefined);
    if (err) return err;
    const fields = { name: input.name.trim(), parts: { ...input.parts }, scene: { ...input.scene, props: [...input.scene.props] } };
    // 沒有或已軟刪除（成員曾被移除）：重新建立
    if (!prev || prev.isDeleted) return { label: `領養「${fields.name}」`, ops: [create('pet', me, { ...fields, adoptedAt: nowIso })], ids: { id: me } };
    const vitals = petVitalsOf(s, me, nowIso);
    if (vitals?.phase === 'dead') {
      const mid = uuid();
      const memorial = { memberId: me, name: prev.name, parts: prev.parts, adoptedAt: prev.adoptedAt ?? null, diedAt: vitals.diedAt, level: petViews(s, taipeiDate(nowIso)).find((v) => v.id === me)?.level.level ?? 1, days: petDays(prev.adoptedAt ?? prev.createdAt, vitals.diedAt!) };
      return { label: `領養「${fields.name}」`, ops: [create('petMemorial', mid, memorial), patch('pet', me, { ...fields, adoptedAt: nowIso, expSince: nowIso, owned: null })], ids: { id: me, memorialId: mid } };
    }
    const lock = checkPetLock({ name: prev.name, parts: normalizePet(prev.parts, prev.scene).parts }, fields);
    if (lock) return lock;
    const changed: Record<string, unknown> = {};
    if (JSON.stringify(prev.parts) !== JSON.stringify(fields.parts)) changed.parts = fields.parts;
    if (JSON.stringify(prev.scene) !== JSON.stringify(fields.scene)) changed.scene = fields.scene;
    if (!Object.keys(changed).length) return '沒有變更';
    const label = changed.scene && !changed.parts ? '更換背景' : `更換「${fields.name}」的配件`;
    return { label, ops: [patch('pet', me, changed)], ids: { id: me } };
  },
  /**
   * 照顧寵物（任何家人都能照顧任何一隻）：只新增紀錄，效果由 petVitals 推算；fam＝當下的全家狀態快照。
   * 過世的不能照顧；每隻每天最多記 PET_CARE_DAILY_CAP 筆。
   */
  carePet(s: SyncState, me: string | null, petId: string, care: { kind: PetCareKind; food?: string }, fam: PetFam | null, nowIso: string = new Date().toISOString()): Mutation | string {
    if (!me || !getRow(s, 'member', me)) return '請先加入家庭';
    const p = getRow<PetRow>(s, 'pet', petId);
    if (!p || p.isDeleted) return '找不到這隻寵物';
    if (!PET_CARE_KINDS.includes(care.kind)) return '不支援的照顧方式';
    if (care.kind === 'feed' && !PET_FOODS.some(([k]) => k === care.food)) return '請選擇食物';
    if (petVitalsOf(s, petId, nowIso)?.phase === 'dead') return `「${p.name}」已經離開了`;
    const day = taipeiDate(nowIso);
    if (petCares(s, petId).filter((c) => taipeiDate(c.at) === day).length >= PET_CARE_DAILY_CAP) return '今天照顧夠多了';
    const id = uuid();
    const fields: Record<string, unknown> = { petId, kind: care.kind, at: nowIso, fam };
    if (care.kind === 'feed') fields.food = care.food;
    return { label: '照顧寵物', ops: [create('petCare', id, fields)], ids: { id } };
  },
  /** 帶寵物散步（issue 147；issue 284 背景散步加距離 meters）：只記步數、分鐘、公尺（不含位置），只能記自己的 */
  recordPetWalk(s: SyncState, me: string | null, input: { steps: number; minutes: number; date: string; meters?: number }, today: string): Mutation | string {
    if (!me || !getRow(s, 'member', me)) return '請先加入家庭';
    if (!getRow(s, 'pet', me)) return '先領養寵物才能帶出門';
    const steps = Math.round(input.steps);
    const minutes = Math.max(1, Math.round(input.minutes));
    const meters = input.meters === undefined ? undefined : Math.round(input.meters);
    const err = checkPetWalk({ steps, minutes, date: input.date, ...(meters === undefined ? {} : { meters }) }, today);
    if (err) return err;
    const id = uuid();
    return { label: `散步 ${steps.toLocaleString('en-US')} 步`, ops: [create('petWalk', id, { memberId: me, date: input.date, steps, minutes, ...(meters === undefined ? {} : { meters }) })], ids: { id } };
  },
  deletePetWalk(id: string): Mutation {
    return { label: '刪除散步紀錄', ops: [del('petWalk', id)] };
  },
  /** 復原寵物的變更：prev＝修改前（null＝剛領養，復原就是刪除）；memorialId＝重新領養時寫的紀念冊（一起刪掉） */
  /**
   * 用小窩點數兌換還沒解鎖的擺設（只能換自己寵物的）；level＝目前等級。
   * 兌換只記在寵物的 owned，不會自動擺出來；要在自訂畫面擺上去再儲存。
   */
  buyPetProp(s: SyncState, me: string | null, prop: string, level: number, today: string, nowIso: string = new Date().toISOString()): Mutation | string {
    if (!me || !getRow(s, 'member', me)) return '請先加入家庭';
    const prev = getRow<PetRow>(s, 'pet', me);
    if (!prev || prev.isDeleted) return '先領養寵物';
    if (petVitalsOf(s, me, nowIso)?.phase === 'dead') return `「${prev.name}」已經離開了`;
    const view = petViews(s, today).find((v) => v.id === me);
    if (!view) return '找不到你的寵物';
    const err = checkPetBuy(prop, level, view.owned, view.points);
    if (err) return err;
    const name = PET_PROPS.find((o) => o[0] === prop)?.[1] ?? prop;
    return { label: `兌換「${name}」`, ops: [patch('pet', me, { owned: { ...view.owned, [prop]: petPropPrice(prop)! } })], ids: { id: me } };
  },
  /** 復原兌換：owned 換回兌換前的 */
  undoBuy(me: string, prevOwned: Record<string, number> | null | undefined): Mutation {
    return { label: '復原兌換', ops: [patch('pet', me, { owned: prevOwned && Object.keys(prevOwned).length ? prevOwned : null })] };
  },
  undoPet(me: string, prev: { name: string; parts: PetParts; scene: PetScene; adoptedAt?: string | null; expSince?: string | null; owned?: Record<string, number> | null } | null, memorialId?: string): Mutation {
    if (!prev) return { label: '取消領養', ops: [del('pet', me)] };
    const fields: Record<string, unknown> = { name: prev.name, parts: prev.parts, scene: prev.scene };
    if (memorialId) { fields.adoptedAt = prev.adoptedAt ?? null; fields.expSince = prev.expSince ?? null; fields.owned = prev.owned ?? null; }
    return { label: '復原寵物', ops: [patch('pet', me, fields), ...(memorialId ? [del('petMemorial', memorialId)] : [])] };
  },
};
