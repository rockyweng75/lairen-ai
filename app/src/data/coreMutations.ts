import { isValidCarrier } from '@home/shared';
import { checkModuleToggle, isModuleOpen, MODULE_REGISTRY, type ModuleKey, type OpDraft } from '@home/shared';
import type { DeviceClaim, DeviceIdentity, HouseholdKeyGrant, KeySharePlan, PersonalKeyGrant, PersonalKeyProof } from '@home/shared';
import { isShareableService, keyShareGrantId, HOUSEHOLD_RULE_ID, normalizeHouseholdRule, type HouseholdSecurityRule } from '@home/shared';
import type { Audience, Delivery, NotifyCategory, NotifySettings, NotifyState, NotifyStateRow, Role } from '@home/shared';
import { getRow, liveRows, SyncState } from './sync';
import { cleanContact, validateContact, type ContactFields } from '@home/shared';
import { CONTACT_FIELDS, memberContactId, type ContactRow } from './contacts';
import { canSeeThread, isDirect, messageReadId, validateMessage, type MessageLink, type MessageSeal } from '@home/shared';
import { create, patch, del, restore, uuid, type Mutation } from './mutationKit';
import { appModules } from '../modules/registry';

/**
 * 核心的寫入：家庭、家庭訊息、通知、成員、通訊錄（issue 250 從 data/mutations.ts 拆出）。
 * 呼叫端一律用 data/mutations.ts 的 mutations（彙整所有模組）；模組內部可直接用本檔的物件。
 */
const patch_ = patch;

/** 個人帳金鑰封裝：配對轉交（版本 1）id＝成員:裝置；輪換的另加版本，舊版不會被蓋掉 */
// #59：p256 封裝（收件裝置有硬體身分金鑰）另加 :p256，不蓋掉同一台的 X25519 封裝
const grantOp = (g: PersonalKeyGrant): OpDraft => create('personalKeyGrant', `${g.version && g.version > 1 ? `${g.member}:${g.recipient}:v${g.version}` : `${g.member}:${g.recipient}`}${g.alg === 'p256' ? ':p256' : ''}`, { member: g.member, recipient: g.recipient, publicKey: g.publicKey, sealed: g.sealed, ...(g.version && g.version > 1 ? { version: g.version } : {}), ...(g.alg === 'p256' ? { alg: g.alg, agree: g.agree } : {}) });

/** 成員移除時各模組要一起處理的紀錄（issue 248／249；例：issue 147 寵物一起軟刪除） */
const memberRemovedOps = (s: SyncState, memberId: string): OpDraft[] => appModules().flatMap((m) => m.onMemberRemoved?.(s, memberId) ?? []);

export const coreMutations = {
  // ── 家庭 ──
  createHousehold(input: { name: string; memberId: string; displayName: string; modules: ModuleKey[]; spaces: string[]; items: string[]; devices: Record<string, string> }): Mutation & { householdId: string } {
    const householdId = uuid();
    const ops: OpDraft[] = [
      create('household', householdId, { name: input.name.trim() }),
      create('member', input.memberId, { displayName: input.displayName.trim(), role: 'Admin', devices: input.devices }),
      create('onboarding', input.memberId, { done: ['household'], hidden: false }),
    ];
    // 至少保留一個模組：都沒選時開啟第一個預設開啟的模組（居家倉管）
    const fallback = MODULE_REGISTRY.filter((m) => m.defaultEnabled && isModuleOpen(m)).sort((a, b) => a.sortOrder - b.sortOrder)[0]?.key;
    const chosen = MODULE_REGISTRY.some((m) => isModuleOpen(m) && input.modules.includes(m.key)) ? input.modules : ((fallback ? [fallback] : []) as ModuleKey[]);
    for (const m of MODULE_REGISTRY) {
      ops.push(create('module', m.key, { key: m.key, isEnabled: m.required || (isModuleOpen(m) && chosen.includes(m.key)), sortOrder: m.sortOrder }));
    }
    // 模組的初始資料（issue 250；例：居家倉管依選的空間與常用物品建立位置與物品）
    for (const m of appModules()) ops.push(...(m.onHouseholdCreated?.({ memberId: input.memberId, spaces: input.spaces, items: input.items }) ?? []));
    if (input.spaces.length) ops.push(patch('onboarding', input.memberId, { done: ['household', 'spaces'] }));
    return { label: '建立家庭', ops, householdId };
  },
  renameHousehold(id: string, name: string): Mutation {
    return { label: '修改家庭名稱', ops: [patch('household', id, { name: name.trim() })] };
  },
  /** 模組開關：停用只隱藏入口、不刪資料；家庭至少保留一個模組 */
  toggleModule(s: SyncState, key: string, isEnabled: boolean): Mutation | string {
    const enabled = liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key);
    const err = checkModuleToggle(key, isEnabled, enabled);
    if (err) return err;
    return { label: '模組開關', ops: [getRow(s, 'module', key) ? patch('module', key, { isEnabled }) : create('module', key, { key, isEnabled, sortOrder: MODULE_REGISTRY.find((m) => m.key === key)?.sortOrder ?? 99 })] };
  },
  onboarding(s: SyncState, memberId: string, change: { done?: string[]; hidden?: boolean }): Mutation {
    const cur = getRow<{ done: string[] }>(s, 'onboarding', memberId);
    const fields: Record<string, unknown> = {};
    if (change.done) fields.done = Array.from(new Set([...(cur?.done ?? []), ...change.done]));
    if (change.hidden !== undefined) fields.hidden = change.hidden;
    return { label: '開始使用', ops: [cur ? patch('onboarding', memberId, fields) : create('onboarding', memberId, { done: [], hidden: false, ...fields })] };
  },


  // ── 家庭訊息（issue 104-A）──
  /**
   * 傳訊息：全家的文字寫在紀錄裡（外層家庭金鑰加密）；私訊只寫逐裝置封裝（seals，由 session.sealDirect 產生），不寫明文。
   * 只能用自己的身分、只能傳到自己看得到的對話。
   */
  sendMessage(input: { id: string; thread: string; text: string; link: MessageLink | null; seals?: Record<string, MessageSeal> | null; fromPub?: string | null }, me: { member: string; deviceId: string } | null, nowMs: number): Mutation | string {
    if (!me) return '請先加入家庭';
    if (!canSeeThread(input.thread, me.member)) return '只能傳到自己的對話';
    const err = validateMessage(input.text, input.link);
    if (err) return err;
    const direct = isDirect(input.thread);
    if (direct && (!input.seals || !Object.keys(input.seals).length || !input.fromPub)) return '私訊沒有加密，沒有送出';
    const fields = direct
      ? { thread: input.thread, from: me.member, fromDevice: me.deviceId, fromPub: input.fromPub, text: null, link: null, seals: input.seals, sentAt: nowMs }
      : { thread: input.thread, from: me.member, fromDevice: me.deviceId, fromPub: null, text: input.text.trim(), link: input.link, seals: null, sentAt: nowMs };
    return { label: '傳訊息', ops: [create('message', input.id, fields)], ids: { id: input.id } };
  },
  /** 收回自己的訊息（軟刪除，可復原） */
  retractMessage(m: { id: string; from: string }, me: string | null): (Mutation & { undo: Mutation }) | string {
    if (!me || m.from !== me) return '只能收回自己的訊息';
    return { label: '收回訊息', ops: [del('message', m.id)], undo: { label: '復原訊息', ops: [restore('message', m.id)] } };
  },
  /** 已讀：記到這個時間（只往後推，只改自己的） */
  markThreadRead(s: SyncState, thread: string, me: string | null, readAt: number): Mutation | null {
    if (!me || !canSeeThread(thread, me) || !(readAt > 0)) return null;
    const id = messageReadId(thread, me);
    const prev = getRow<{ readAt?: number }>(s, 'messageRead', id);
    if (prev && (prev.readAt ?? 0) >= readAt) return null;
    return { label: '已讀', ops: [create('messageRead', id, { thread, member: me, readAt })] };
  },


  // ── 通知 ──
  /** 個人通知狀態（已讀、完成、略過、明天再提醒）；以成員＋通知 key 決定 id，多台裝置合併 */
  notifyState(memberId: string, key: string, fields: Partial<{ state: NotifyState; readAt: string | null; snoozeUntil: string | null; title: string; body: string; category: string; handledAt: string | null }>, label = '更新通知'): Mutation {
    return { label, ops: [create('notificationState', `${memberId}:${key}`, { memberId, key, ...fields })] };
  },
  markAllRead(memberId: string, keys: string[], nowIso: string): Mutation {
    return { label: '全部已讀', ops: keys.map((key) => create('notificationState', `${memberId}:${key}`, { memberId, key, readAt: nowIso })) };
  },
  /** 復原到之前的狀態 */
  revertNotify(memberId: string, key: string, prev: NotifyStateRow | undefined): Mutation {
    return coreMutations.notifyState(memberId, key, { state: prev?.state ?? 'Open', readAt: prev?.readAt ?? null, snoozeUntil: prev?.snoozeUntil ?? null }, '復原通知');
  },
  /** 家庭規則：只有管理者能改「誰收到」與提前天數 */
  saveNotifyRule(role: Role, category: NotifyCategory, fields: { audience: Audience; leadDays: number | null }): Mutation | string {
    if (role !== 'Admin') return '只有管理者可以修改誰收到通知';
    if (fields.leadDays != null && !(fields.leadDays >= 0 && fields.leadDays <= 90)) return '提前天數需在 0–90 天';
    return { label: '更新通知規則', ops: [create('notificationRule', `rule:${category}`, { category, ...fields })] };
  },
  saveNotifyPref(memberId: string, category: NotifyCategory, delivery: Delivery): Mutation {
    return { label: '更新通知方式', ops: [create('notificationPref', `${memberId}:${category}`, { memberId, category, delivery })] };
  },
  saveNotifySettings(memberId: string, st: NotifySettings): Mutation | string {
    const ok = (v: string | null) => v == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (!ok(st.quietFrom) || !ok(st.quietTo) || !ok(st.digestTime) || !ok(st.eveningTime ?? null)) return '時間格式應為 HH:MM';
    if ((st.quietFrom == null) !== (st.quietTo == null)) return '勿擾時段需同時設定開始與結束';
    return { label: '更新通知設定', ops: [create('notificationSettings', memberId, { memberId, ...st })] };
  },


  // ── 成員 ──
  joinMember(memberId: string, displayName: string, devices: Record<string, string>, inviteNonce?: string): Mutation {
    return {
      label: '加入家庭',
      ops: [create('member', memberId, { displayName: displayName.trim(), role: 'Member', devices, ...(inviteNonce ? { inviteNonce } : {}) }), create('onboarding', memberId, { done: ['household', 'spaces', 'invite'], hidden: false })],
    };
  },
  updateMember(id: string, fields: { displayName?: string; role?: 'Admin' | 'Member' }): Mutation {
    return { label: '更新成員', ops: [patch('member', id, fields)] };
  },
  /** 沒設定同步時移除成員（有同步時走 rotateHouseholdKey）；模組一樣一起處理自己的資料 */
  removeMember(s: SyncState, id: string): Mutation {
    return { label: '移除成員', ops: [del('member', id), ...memberRemovedOps(s, id)] };
  },
  /** 發布這台裝置的公鑰（換金鑰時用來包裝新金鑰） */
  publishDevice(memberId: string, devices: Record<string, string>): Mutation {
    return { label: '登記裝置', ops: [patch('member', memberId, { devices })] };
  },
  /** 同一成員的新裝置登記（附配對碼證明；以 deviceId 為 id，多台裝置不互相覆蓋） */
  deviceClaim(claim: DeviceClaim): Mutation {
    return { label: '登記我的另一台裝置', ops: [create('deviceClaim', claim.deviceId, { ...claim })] };
  },
  /**
   * 裝置身分（#59，id＝裝置 id）：只有公鑰、自簽與硬體證明憑證鏈；私鑰在安全晶片或加密區，不寫進紀錄。
   * 只能登記這台自己的身分（成員與裝置要一致）。
   */
  deviceIdentity(r: DeviceIdentity, me: { memberId: string; deviceId: string }): Mutation | string {
    if (r.member !== me.memberId || r.deviceId !== me.deviceId) return '只能登記這台裝置的身分金鑰';
    const fields: Record<string, unknown> = { member: r.member, deviceId: r.deviceId, devicePub: r.devicePub, sign: r.sign, agree: r.agree, hw: r.hw, at: r.at, sig: r.sig, strongBox: r.strongBox ?? null, attest: r.attest ?? null };
    return { label: r.hw ? '登記安全晶片身分金鑰' : '登記裝置身分金鑰', ops: [create('deviceIdentity', r.deviceId, fields)] };
  },
  /**
   * 全家共用的安全規則（#59）：新裝置需要硬體證明、信任的自架環境、仍然信任的未驗證裝置。任一成員可設，寫進變更紀錄同步給全家。
   * 信任的自架環境只有這台的同步目的地是自架（私有網段或標記為自架）時才能開啟；關閉隨時可以。
   */
  setHouseholdRule(s: SyncState, patch: Partial<HouseholdSecurityRule>, me: string | null, ctx: { selfHost: boolean; reason?: string }): Mutation | string {
    if (!me) return '加入家庭後才能設定';
    if (patch.trustedSelfHost === true && !ctx.selfHost) return '同步網址是家裡的私有網段（或標記為自架）才能開啟';
    const cur = normalizeHouseholdRule(getRow(s, 'householdRule', HOUSEHOLD_RULE_ID));
    const next = normalizeHouseholdRule({ ...cur, ...patch });
    const label = ctx.reason
      ?? (patch.requireAttestation !== undefined ? (next.requireAttestation ? '開啟「新裝置需要硬體證明」' : '關閉「新裝置需要硬體證明」')
        : patch.trustedSelfHost !== undefined ? (next.trustedSelfHost ? '開啟「信任的自架環境」' : '關閉「信任的自架環境」')
          : '更新仍然信任的裝置');
    const fields = { ...next, changedBy: me };
    const exists = !!getRow(s, 'householdRule', HOUSEHOLD_RULE_ID);
    return { label, ops: [exists ? patch_('householdRule', HOUSEHOLD_RULE_ID, fields) : create('householdRule', HOUSEHOLD_RULE_ID, fields)] };
  },
  /** 刪除這台的身分（離開「最高」）：之後家人改回 v2 封裝 */
  removeDeviceIdentity(deviceId: string): Mutation {
    return { label: '刪除裝置身分金鑰', ops: [del('deviceIdentity', deviceId)] };
  },
  /** 個人帳金鑰封裝給同一成員的其他裝置：只含收件裝置 id、公鑰與密文 */
  personalKeyGrants(grants: PersonalKeyGrant[]): Mutation {
    return { label: '轉交個人帳金鑰', ops: grants.map(grantOp) };
  },
  /** 這台裝置持有目前個人帳金鑰的證明（只有 HMAC，不含金鑰） */
  personalKeyProof(p: PersonalKeyProof): Mutation {
    return { label: '登記裝置金鑰證明', ops: [create('personalKeyProof', `${p.member}:${p.deviceId}`, { member: p.member, deviceId: p.deviceId, publicKey: p.publicKey, version: p.version, proof: p.proof, ...(p.name ? { name: p.name } : {}) })] };
  },

  // ── 通訊錄（issue 106）：一般聯絡人明文同步；私人與沒分享的成員卡用個人金鑰加密（家人裝置只看到密文） ──
  saveContact(s: SyncState, editingId: string | null, input: Partial<ContactFields> & { private?: boolean }, me: string | null, seal: ((v: ContactFields) => string) | null): Mutation | string {
    const f = cleanContact(input);
    const err = validateContact(f);
    if (err) return err;
    if (input.private && (!me || !seal)) return '這台裝置還沒有個人金鑰，不能存私人聯絡人';
    const prev = editingId ? getRow<ContactRow>(s, 'contact', editingId) : undefined;
    if (editingId && (!prev || prev.isDeleted)) return '找不到這位聯絡人';
    if (prev?.memberId) return '家人的聯絡方式由本人填寫';
    if (prev?.ownerUserId && prev.ownerUserId !== me) return '這是別人的私人聯絡人';
    const id = editingId ?? uuid();
    const label = editingId ? `編輯聯絡人「${f.name}」` : `新增聯絡人「${f.name}」`;
    // 私人：只存密文；明文欄位一律清空（從一般改成私人時把舊明文蓋掉）
    const fields: Record<string, unknown> = input.private
      ? { ownerUserId: me, sealed: seal!(f), ...Object.fromEntries(CONTACT_FIELDS.map((k) => [k, null])) }
      : { ownerUserId: null, sealed: null, ...Object.fromEntries(CONTACT_FIELDS.map((k) => [k, f[k] ?? null])) };
    if (!editingId) {
      // 新增時不寫多餘的 null 欄位
      for (const k of Object.keys(fields)) if (fields[k] === null) delete fields[k];
      return { label, ops: [create('contact', id, fields)], ids: { id } };
    }
    return { label, ops: [patch('contact', id, fields)], ids: { id } };
  },
  deleteContact(s: SyncState, id: string, me: string | null): Mutation | string {
    const r = getRow<ContactRow>(s, 'contact', id);
    if (!r || r.isDeleted) return '找不到這位聯絡人';
    if (r.memberId) return '家人的資料卡不能刪除';
    if (r.ownerUserId && r.ownerUserId !== me) return '這是別人的私人聯絡人';
    return { label: '刪除聯絡人', ops: [del('contact', id)] };
  },
  restoreContact(id: string): Mutation {
    return { label: '復原聯絡人', ops: [restore('contact', id)] };
  },
  /** 自己的成員卡：聯絡方式由本人填寫、本人決定是否分享給家人（預設不分享＝存密文） */
  saveMemberContact(s: SyncState, memberId: string, me: string | null, input: Partial<ContactFields>, share: boolean, seal: ((v: ContactFields) => string) | null): Mutation | string {
    if (!me || memberId !== me) return '只有本人可以修改自己的聯絡方式';
    const name = getRow<{ displayName: string }>(s, 'member', me)?.displayName ?? '我';
    const f = cleanContact({ ...input, name, category: 'family', emergency: false, links: [] });
    const err = validateContact(f);
    if (err) return err;
    if (!share && !seal) return '這台裝置還沒有個人金鑰，不能只存在自己這裡';
    const id = memberContactId(me);
    const info: Record<string, unknown> = Object.fromEntries(CONTACT_FIELDS.filter((k) => k !== 'name' && k !== 'category').map((k) => [k, share ? f[k] ?? null : null]));
    const fields: Record<string, unknown> = { memberId: me, shared: share, ownerUserId: share ? null : me, sealed: share ? null : seal!(f), ...info };
    const prev = getRow<ContactRow>(s, 'contact', id);
    return { label: share ? '更新我的聯絡方式（分享給家人）' : '更新我的聯絡方式（只有我看得到）', ops: [prev ? patch('contact', id, fields) : create('contact', id, fields)], ids: { id } };
  },


  // ── 成員：金鑰分享、移除裝置、換家庭金鑰 ──
  /**
   * 金鑰分享給家人（#93）：分享紀錄（不含金鑰）＋逐裝置封裝（只有密文）＋刪除舊版本封裝，同一個 operationId。
   * 只接受可分享的服務；紀錄欄位白名單，金鑰明文不可能被寫進來。
   */
  keyShare(plan: KeySharePlan): Mutation | string {
    const sh = plan.share;
    if (!isShareableService(sh.service)) return '這種金鑰不能分享';
    if (plan.shareId !== `${sh.service}:${sh.ownerDevice}`) return '分享紀錄不正確';
    if (plan.grants.some((g) => g.share !== plan.shareId || g.service !== sh.service || g.version !== sh.version || g.from !== sh.ownerDevice)) return '封裝紀錄不正確';
    if (!plan.changed) return '沒有需要更新的分享';
    const operationId = uuid();
    const ops: OpDraft[] = [create('keyShare', plan.shareId, { service: sh.service, owner: sh.owner, ownerDevice: sh.ownerDevice, ownerPub: sh.ownerPub, version: sh.version, hosts: [...sh.hosts], active: sh.active, operationId })];
    for (const id of plan.deleteGrants) ops.push(del('keyShareGrant', id));
    for (const g of plan.grants) {
      ops.push(create('keyShareGrant', keyShareGrantId(g.share, g.recipient, g.version), { share: g.share, service: g.service, version: g.version, recipient: g.recipient, recipientPub: g.recipientPub, from: g.from, fromPub: g.fromPub, sealed: g.sealed, operationId }));
    }
    const label = !sh.active ? '停止分享金鑰給家人' : plan.isNew ? '分享金鑰給家人' : '更新分享給家人的金鑰';
    return { label, ops };
  },
  /**
   * 移除本人的某台裝置（#45）：寫 deviceRevoke、從成員資料拿掉這台的公鑰，並附上新版個人帳金鑰的封裝。
   * 只能移除自己名下、不是目前這台的裝置；新金鑰本身不在紀錄裡。
   */
  revokeDevice(s: SyncState, input: { memberId: string; myDeviceId: string; deviceId: string; version: number; grants: PersonalKeyGrant[]; epoch?: number; upToSeq?: number }): Mutation | string {
    const me = getRow<{ devices?: Record<string, string> }>(s, 'member', input.memberId);
    if (!me) return '找不到你的成員資料';
    if (input.deviceId === input.myDeviceId) return '不能移除目前這台裝置';
    if (!me.devices?.[input.deviceId]) return '只能移除自己的裝置';
    if (input.grants.some((g) => g.member !== input.memberId || g.recipient === input.deviceId || g.version !== input.version)) return '金鑰封裝不正確';
    const { [input.deviceId]: _removed, ...rest } = me.devices;
    return {
      label: '移除裝置並更換個人帳金鑰',
      ops: [
        create('deviceRevoke', input.deviceId, { member: input.memberId, deviceId: input.deviceId, by: input.myDeviceId, version: input.version, publicKey: me.devices[input.deviceId], ...(input.epoch != null ? { epoch: input.epoch } : {}), ...(input.upToSeq != null ? { upToSeq: input.upToSeq } : {}) }),
        patch('member', input.memberId, { devices: rest }),
        ...input.grants.map(grantOp),
      ],
    };
  },
  /**
   * 換家庭金鑰與同步權杖（#52），一個 Mutation、同一個 operationId：
   * - 移除本人的裝置（revokeDevice）或移除成員（removeMember，他的每台裝置都寫 deviceRevoke）
   * - 新家庭金鑰封裝給其餘有效裝置（householdKeyGrant）與輪換摘要（householdRotation）
   * 紀錄裡只有裝置 id、公鑰、密文與版本；金鑰與權杖明文只在這台裝置。
   */
  rotateHouseholdKey(
    s: SyncState,
    input: {
      memberId: string;
      myDeviceId: string;
      epoch: number;
      rotation: string;
      grants: HouseholdKeyGrant[];
      /** 移除本人的另一台裝置（附新版個人帳金鑰封裝） */
      revoke?: { deviceId: string; upToSeq: number; personalVersion: number; personalGrants: PersonalKeyGrant[] };
      /** 移除成員（他的裝置 → 已收到的流水號） */
      removeMember?: { memberId: string; upToSeq: Record<string, number> };
    },
  ): Mutation | string {
    if (input.revoke && input.removeMember) return '一次只能移除一台裝置或一位成員';
    if (!input.rotation || input.epoch < 2) return '金鑰版本不正確';
    const operationId = `rotate:${input.rotation}`;
    const ops: OpDraft[] = [];
    const excluded = new Set<string>();
    let label = '';
    if (input.revoke) {
      const m = coreMutations.revokeDevice(s, { memberId: input.memberId, myDeviceId: input.myDeviceId, deviceId: input.revoke.deviceId, version: input.revoke.personalVersion, grants: input.revoke.personalGrants, epoch: input.epoch, upToSeq: input.revoke.upToSeq });
      if (typeof m === 'string') return m;
      excluded.add(input.revoke.deviceId);
      ops.push(...m.ops);
      label = '移除裝置並更換家庭金鑰';
    } else if (!input.removeMember) {
      // 只換金鑰（同時輪換被別台搶先、對方那次包含了要排除的裝置時再換一次）：已移除的裝置都不封裝
      for (const r of liveRows<{ deviceId: string }>(s, 'deviceRevoke')) excluded.add(r.deviceId);
      label = '更換家庭金鑰';
    } else {
      const target = getRow<{ devices?: Record<string, string> }>(s, 'member', input.removeMember!.memberId);
      if (!target) return '找不到這位成員';
      if (input.removeMember!.memberId === input.memberId) return '不能移除自己';
      ops.push(del('member', input.removeMember!.memberId));
      // 成員移除時，模組一起處理自己的資料（issue 248／249；例：issue 147 寵物一起軟刪除）
      ops.push(...memberRemovedOps(s, input.removeMember!.memberId));
      for (const [deviceId, publicKey] of Object.entries(target.devices ?? {})) {
        excluded.add(deviceId);
        const upToSeq = input.removeMember!.upToSeq[deviceId] ?? 0;
        ops.push(create('deviceRevoke', deviceId, { member: input.removeMember!.memberId, deviceId, by: input.myDeviceId, publicKey, epoch: input.epoch, upToSeq }));
      }
      label = '移除成員並更換金鑰';
    }
    if (input.grants.some((g) => g.epoch !== input.epoch || g.rotation !== input.rotation || g.from !== input.myDeviceId || excluded.has(g.recipient))) return '金鑰封裝不正確';
    for (const g of input.grants) ops.push(create('householdKeyGrant', `${g.epoch}:${g.recipient}:${g.rotation}`, { ...g }));
    ops.push(create('householdRotation', input.rotation, { epoch: input.epoch, by: input.myDeviceId, revoked: [...excluded], removedMember: input.removeMember?.memberId ?? null, recipients: input.grants.map((g) => g.recipient) }));
    return { label, ops: ops.map((o) => (o.kind === 'create' ? { ...o, fields: { ...o.fields, operationId } } : o)), ids: { operationId } };
  },
  /** 換金鑰：把新金鑰分別包裝給每台裝置（用舊金鑰加密傳送，被移除的人沒有私鑰解不開） */
  keyGrants(grants: Array<{ epoch: number; recipient: string; from: string; wrapped: string }>): Mutation {
    return { label: '更換家庭金鑰', ops: grants.map((g) => create('keyring', `${g.epoch}:${g.recipient}`, g)) };
  },
  restoreMember(id: string): Mutation {
    return { label: '復原成員', ops: [restore('member', id)] };
  },
  // ── 成員：電子發票載具（#62；成員資料屬於核心） ──
  setCarrier(memberId: string, carrier: string | null): Mutation | string {
    if (carrier !== null && !isValidCarrier(carrier)) return '格式為「/」加 7 碼英數字，例如 /AB12C3D';
    return { label: '設定載具', ops: [patch('member', memberId, { eInvoiceCarrier: carrier })] };
  },
  /** 是否讓家人在賣場模式與條碼頁出示我的載具 */
  setCarrierShare(memberId: string, share: boolean): Mutation {
    return { label: share ? '讓家人出示載具' : '不讓家人出示載具', ops: [patch('member', memberId, { shareCarrier: share })] };
  },
};
