import { ONLINE_PROVIDERS, analysisSystemPrompt, todayTaipei, type OnlineConfig } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useToast, type ToastOptions } from '../components';
import { CARD_MODULE, confirmCard, continueFollowUp, matchItem, planFollowUp, respond, understand, type Card, type ChatMessage, type EngineMode, type OnlineModel } from '../data/assistant';
import { cancelCommand, editCommand, followOn, helpText, listQuery, ruleParse, smallTalk, spendQuery, splitCommands, type FollowUp, type Intent } from '@home/shared';
import { applyCardEdit, listAnswer, spendAnswer, talkReply } from '../data/assistantTalk';
import { appModules } from '../modules/registry';
import { ruleContext } from '../data/assistant';
import { budgetNotice, decorateReply } from '../data/persona';
import { usePersona } from './usePersona';
import { ACCESS_KEY, deviceModelEnabled, type AccessChoices } from '../data/access';
import { analysisSummary } from '../modules/ledger/analysis';
import { setScanCodes } from '../data/handoff';
import { onKeyShareChange } from '../data/keyShare';
import { LOCAL_LIFE_TOPICS, lifeAnswer } from '../modules/life/answer';
import { intentModule, lockName, type LockKey } from '../data/moduleLock';
import { isModuleOn } from '../data/modules';
import { mutations } from '../data/mutations';
import { collectOnlineForbidden, guardOnlineCall } from '../data/onlineScope';
import { contactViews } from '../data/contacts';
import { callOnline, DEFAULT_ONLINE, loadOnline, loadSharedOnline, onlineReady, photoForModel, type OnlineSettings } from '../data/onlineModel';
import { persist } from '../data/persist';
import { makePhotoCache } from '../data/photoCache';
import { analyzePhoto } from '../data/photoPipeline';
import { recognizeText, scanCodes } from '../data/deviceOcr';
import { useSession } from '../data/session';
import { activeVehicles, parseOdometerCommand } from '../modules/vehicle/data';
import { useModuleLocks } from './AppLock';
import { useLocalAi } from './useLocalAi';

const MAX = 200;
/** 照片辨識結果快取（只在這台裝置） */
export const photoCache = makePhotoCache(persist);
const sha256 = (data: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, data);

/**
 * 助手對話（＃107：/assistant 全頁與「來人」面板共用）：本機 Gemini → 內建規則 → 線上模型；
 * 寫入前一律以確認卡片讓使用者確認，確認經 mutations 寫入。對話只存在這台裝置（每位成員一份）。
 */
export function useAssistantChat(opts: { onNavigate?: (href: string) => void; /** 在 BottomSheet（Modal）裡時改用畫面內的提示 */ show?: (o: ToastOptions) => void } = {}) {
  const realToast = useToast();
  const toast = opts.show ? { show: opts.show } : realToast;
  const router = useRouter();
  const go = (href: string) => (opts.onNavigate ? opts.onNavigate(href) : router.push(href as never));
  const { sync, me, household, mutate, sealPersonal, openPrivate } = useSession();
  const ai = useLocalAi();
  // ＃113 管家語氣：回覆開頭一句（嚴肅情境不加）；記住上一句避免連續重複
  const [persona, , personaLoaded] = usePersona();
  const lastLine = useRef<string | null>(null);
  const withPersona = (intent: Parameters<typeof decorateReply>[1], reply: Parameters<typeof decorateReply>[2]) => {
    const d = decorateReply(persona, intent, reply, lastLine.current, Math.random());
    if (d.line) lastLine.current = d.line;
    return d.text;
  };
  // #94：問題用到上鎖且還沒解鎖的模組時，先要求解鎖
  const { hidden } = useModuleLocks();
  const [unlockFor, setUnlockFor] = useState<ChatMessage | null>(null);
  const [mode, setModeState] = useState<EngineMode>('auto');
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, { field: string; error: string }>>({});
  const [online, setOnline] = useState<OnlineSettings>(DEFAULT_ONLINE);
  const [access, setAccessState] = useState<Partial<AccessChoices> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const deviceModel = deviceModelEnabled(access);
  const msgsRef = useRef<ChatMessage[]>([]);
  const key = household && me ? `assistant.${household.id}.${me.id}` : null;

  useEffect(() => {
    if (!key) return;
    void persist.read<ChatMessage[]>(key).then((m) => { if (m) { msgsRef.current = m; setMsgs(m); } setLoaded(true); });
    void persist.read<EngineMode>('assistant.mode').then((m) => m && setModeState(m));
  }, [key]);
  useEffect(() => { void loadOnline().then(setOnline); void persist.read<AccessChoices>(ACCESS_KEY).then(setAccessState).catch(() => 0); }, []);
  // #93 家人分享的線上模型金鑰：自己的沒設定才用
  const [sharedOnline, setSharedOnline] = useState<OnlineSettings | null>(null);
  useEffect(() => { const load = () => void loadSharedOnline().then(setSharedOnline).catch(() => setSharedOnline(null)); load(); return onKeyShareChange(load); }, []);
  const effOnline = onlineReady(online) ? online : sharedOnline && onlineReady(sharedOnline) ? sharedOnline : online;
  const save = (next: ChatMessage[]) => {
    const trimmed = next.slice(-MAX);
    msgsRef.current = trimmed;
    setMsgs(trimmed);
    if (key) void persist.write(key, trimmed);
  };
  const append = (m: Omit<ChatMessage, 'id' | 'at'>) => { const full = { id: Crypto.randomUUID(), at: new Date().toISOString(), ...m }; save([...msgsRef.current, full]); return full; };
  const patch = (id: string, p: Partial<ChatMessage>) => save(msgsRef.current.map((m) => (m.id === id ? { ...m, ...p } : m)));
  const onlineModel: OnlineModel | null = onlineReady(effOnline) ? { config: effOnline, call: guardOnlineCall((c: OnlineConfig, r) => callOnline({ ...c, boundHost: effOnline.boundHost }, r), () => collectOnlineForbidden(sync, household?.id ?? null, { id: me?.id ?? null, open: openPrivate })) } : null;
  const providerName = onlineModel ? ONLINE_PROVIDERS[effOnline.provider].name : null;
  const setMode = (v: EngineMode) => { setModeState(v); void persist.write('assistant.mode', v); };
  const setAccess = (next: Partial<AccessChoices>) => { setAccessState(next); void persist.write(ACCESS_KEY, next); };

  const askUnlock = (mod: LockKey, q: string) => {
    append({ role: 'assistant', engine: 'rules', text: `這個問題會用到「${lockName(mod)}」的資料，${lockName(mod)}已上鎖。解鎖後再回答。`, locked: { module: mod, question: q, state: 'pending' } });
  };

  /** 依問題回覆；用到上鎖模組的資料時先要求解鎖（不查、不回答內容） */
  const answer = async (q: string, locked: Set<LockKey>, extra: Partial<ChatMessage> = {}) => {
    const today = todayTaipei();
    // 車輛快速里程（「家用車 48500」）：開快速里程面板讓使用者確認後才寫入
    const odo = isModuleOn(sync, 'vehicle') ? parseOdometerCommand(q, activeVehicles(sync)) : null;
    if (odo) {
      if (locked.has('vehicle')) return askUnlock('vehicle', q);
      append({ role: 'assistant', engine: 'rules', text: `把「${odo.name}」里程更新為 ${odo.km.toLocaleString('en-US')} km？開啟快速里程確認後才會寫入。`, link: { label: '確認里程', href: `/vehicle?action=odometer&vehicle=${odo.vehicleId}&km=${odo.km}` }, ...extra });
      return;
    }
    const fopts = { enabled: (m: Parameters<typeof isModuleOn>[1]) => isModuleOn(sync, m), contacts: contactViews(sync, me?.id ?? null, openPrivate).map((c) => c.name) };
    // 追問中（10 分鐘內）：這句話先當成上一題的答案
    const pending = [...msgsRef.current].reverse().find((m) => m.role === 'assistant');
    if (pending?.ask?.state === 'pending' && Date.now() - Date.parse(pending.at) < 10 * 60 * 1000) {
      patch(pending.id, { ask: { ...pending.ask, state: 'done' } });
      const step = continueFollowUp(sync, pending.ask, q, today, fopts);
      if (step.kind === 'cancel') { append({ role: 'assistant', engine: 'rules', text: '好的，取消了。' }); return; }
      if (step.kind === 'ask') return askNext(step.ask, pending.ask.round + 1, pending.ask.input, locked);
      if (step.kind === 'respond') return reply(step.intent, { intent: step.intent, engine: 'rules' as const }, pending.ask.input, locked, extra);
    }
    if (await converse(q, today, locked, fopts.contacts, extra)) return;
    const u = await understand(q, sync, today, mode, deviceModel ? ai.engine : null, 8000, mode === 'rules' ? null : onlineModel, { hidden: locked });
    const plan = planFollowUp(sync, u.intent, q, today, fopts);
    const mod0 = intentModule(plan.intent);
    if (mod0 && locked.has(mod0)) return askUnlock(mod0, q);
    if (plan.ask) return askNext(plan.ask, 1, q, locked, u);
    return reply(u.intent, u, q, locked, extra);
  };

  /** 對話輔助（內建規則、只讀本機資料）：閒聊、改卡片、取消、「那牛奶呢」、一句多筆、花費與清單查詢；處理了回傳 true */
  const converse = async (q: string, today: string, locked: Set<LockKey>, contacts: string[], extra: Partial<ChatMessage>): Promise<boolean> => {
    const say = (text: string, more: Partial<ChatMessage> = {}) => { append({ role: 'assistant', engine: 'rules', text, ...more }); return true; };
    const talk = smallTalk(q);
    if (talk) return say(talkReply(talk, helpText((m) => isModuleOn(sync, m), appModules().flatMap((m) => (m.assistHelp ? [{ module: m.key, line: m.assistHelp }] : [])))));
    const recent = [...msgsRef.current].reverse().find((m) => m.role === 'assistant' && Date.now() - Date.parse(m.at) < 10 * 60 * 1000);
    const lastCard = [...msgsRef.current].reverse().find((m) => m.role === 'assistant' && m.card);
    if (cancelCommand(q) && lastCard?.card) {
      if (lastCard.card.state === 'pending') { patch(lastCard.id, { card: { ...lastCard.card, state: 'cancelled' } }); return say('已取消剛剛那張卡片，沒有寫入。'); }
      if (lastCard.card.state === 'confirmed') return say('剛剛那筆已經寫入了，可以到那一頁左滑刪除（刪除後可以復原）。', lastCard.card.result ? { link: { label: '前往查看', href: lastCard.card.result.href } } : {});
      return say('剛剛那張卡片已經取消了。');
    }
    const edit = editCommand(q, today);
    if (edit && lastCard?.card?.state === 'pending') {
      const r = applyCardEdit(lastCard.card, edit);
      if (r) { patch(lastCard.id, { card: r.card }); return say(r.text); }
    }
    if (recent?.intent) {
      const next = followOn(recent.intent, q, { ...ruleContext(sync, today), contacts });
      if (next) { await reply(next, { intent: next, engine: 'rules' }, q, locked, extra); return true; }
    }
    const spend = spendQuery(q);
    if (spend && isModuleOn(sync, 'ledger')) {
      if (locked.has('ledger')) { askUnlock('ledger', q); return true; }
      return say(spendAnswer(sync, spend, today), { link: { label: '前往報表', href: '/ledger/report' } });
    }
    const lq = listQuery(q);
    if (lq && isModuleOn(sync, 'inventory')) {
      if (locked.has('inventory')) { askUnlock('inventory', q); return true; }
      const a = listAnswer(sync, lq, today);
      return say(a.text, { link: { label: '前往查看', href: a.href } });
    }
    const parts = splitCommands(q, ruleContext(sync, today));
    if (parts.length > 1) {
      say(`分成 ${parts.length} 筆，每筆都確認後才會寫入：`);
      for (const p of parts) { const it = ruleParse(p, ruleContext(sync, today)); await reply(it, { intent: it, engine: 'rules' }, p, locked, extra); }
      return true;
    }
    return false;
  };

  /** 追問一句（附快速回覆）；答案在下一句補上 */
  const askNext = (ask: FollowUp, round: number, q: string, locked: Set<LockKey>, u?: { engine: ChatMessage['engine']; note?: string; provider?: string }) => {
    const mod = intentModule(ask.intent);
    if (mod && locked.has(mod)) return askUnlock(mod, q);
    append({ role: 'assistant', engine: u?.engine ?? 'rules', note: u?.note, provider: u?.provider, text: ask.question, quick: ask.options.length ? ask.options : undefined, ask: { ...ask, state: 'pending', round } });
  };

  const reply = async (intent: Intent, u: { intent: Intent; engine: ChatMessage['engine']; note?: string; provider?: string }, q: string, locked: Set<LockKey>, extra: Partial<ChatMessage>) => {
    const today = todayTaipei();
    u = { ...u, intent };
    const mod = intentModule(u.intent);
    if (mod && locked.has(mod)) return askUnlock(mod, q);
    // ＃108 生活資訊：只讀快取回答（不發請求）
    if (u.intent.intent === 'life_query' && u.intent.topic) {
      if (!isModuleOn(sync, 'life') && !LOCAL_LIFE_TOPICS.includes(u.intent.topic)) { append({ role: 'assistant', engine: u.engine, note: u.note, provider: u.provider, text: '生活資訊模組沒有開啟，可以到家庭與設定開啟。', link: { label: '前往家庭與設定', href: '/household' } }); return; }
      const a = await lifeAnswer(u.intent.topic, u.intent.date, today, q);
      append({ role: 'assistant', engine: u.engine, note: u.note, provider: u.provider, ...a });
      return;
    }
    const res = respond(sync, u.intent, today, { onlineProvider: mode === 'rules' ? null : providerName, question: q, summary: u.intent.intent === 'needs_cloud' && onlineModel ? analysisSummary(sync, today) : undefined, enabled: (m) => isModuleOn(sync, m), contacts: u.intent.intent === 'contact_action' ? contactViews(sync, me?.id ?? null, openPrivate) : undefined, me: me?.id ?? null });
    const it = u.intent.intent === 'query_stock' ? matchItem(sync, u.intent.item, 'Consumable') : null;
    const lowStock = it?.low ? { name: it.name, left: `${Math.round(it.stock * 100) / 100} ${it.baseUnit}` } : undefined;
    const text = withPersona(u.intent, { ...res, external: extra.external, lowStock });
    append({ role: 'assistant', engine: u.engine, note: u.note, provider: u.provider, ...res, ...extra, text, intent: u.intent });
    if (res.navigate) go(res.navigate);
  };

  const send = async (input: string, extra: Partial<ChatMessage> = {}) => {
    const q = input.trim();
    if (!q || busy) return;
    setBusy(true);
    append({ role: 'user', text: q });
    try { await answer(q, hidden, extra); } finally { setBusy(false); }
  };

  const afterUnlock = async (m: ChatMessage) => {
    setUnlockFor(null);
    if (!m.locked) return;
    patch(m.id, { locked: { ...m.locked, state: 'done' } });
    if (!m.locked.question) { append({ role: 'assistant', text: '已解鎖，請再傳一次照片或再按一次確認。' }); return; }
    setBusy(true);
    const rest = new Set(hidden);
    rest.delete(m.locked.module as LockKey);
    try { await answer(m.locked.question, rest); } finally { setBusy(false); }
  };

  /** 分析問題：使用者同意後才送出彙總 */
  const answerConsent = async (m: ChatMessage, ok: boolean) => {
    if (!m.consent || m.consent.state !== 'pending') return;
    patch(m.id, { consent: { ...m.consent, state: ok ? 'sent' : 'declined' } });
    if (!ok) { append({ role: 'assistant', text: '好的，沒有送出。可以到報表頁看趨勢與提示。', link: { label: '前往報表', href: '/ledger/report' } }); return; }
    if (!onlineModel) return;
    setBusy(true);
    try {
      const text = await onlineModel.call(onlineModel.config, { system: analysisSystemPrompt(), text: `問題：${m.consent.question}\n\n彙總：\n${m.consent.summary}`, maxTokens: 600 });
      append({ role: 'assistant', text: text.trim(), engine: 'online', provider: providerName ?? undefined, note: '已傳送彙總數字' });
    } catch (e) {
      append({ role: 'assistant', text: `${(e as Error).message}。` });
    }
    setBusy(false);
  };

  /** 照片：能在手機上做的先做（條碼 → 文字辨識 → 只送文字），最後才送照片；結果一律先產生確認。回傳 needsSettings＝需要開線上模型 */
  const sendPhoto = async (uri: string): Promise<{ needsSettings?: boolean }> => {
    if (busy) return {};
    append({ role: 'user', text: '（照片）', photo: uri });
    if (hidden.has('inventory')) { askUnlock('inventory', ''); return {}; }
    setBusy(true);
    const today = todayTaipei();
    try {
      const r = await analyzePhoto(sync, uri, today, { scanCodes, recognizeText, online: onlineModel, photoForModel, cache: photoCache, hash: sha256 }, providerName ?? undefined);
      if (r.kind === 'invoice') {
        // 電子發票：交給掃描頁的發票確認（與掃描 QR 相同流程）
        append({ role: 'assistant', text: '讀到電子發票 QR Code，開啟發票確認。', engine: 'device', note: '讀取條碼，沒有傳送資料', link: { label: '開啟發票確認', href: '/scan' } });
        setScanCodes(r.codes);
        go('/scan');
      } else {
        append({ role: 'assistant', ...r.message });
        if (r.kind === 'needsOnline' && !onlineModel && !r.message.engine) return { needsSettings: true };
      }
    } catch (e) {
      append({ role: 'assistant', text: `${(e as Error).message}。` });
    } finally {
      setBusy(false);
    }
    return {};
  };

  const updateCard = (id: string, card: Card) => patch(id, { card });
  const clearError = (id: string, field?: string) => {
    if (field && errors[id]?.field !== field) return;
    const { [id]: _, ...rest } = errors;
    setErrors(rest);
  };
  const confirm = (m: ChatMessage) => {
    // #94／＃108：卡片所屬模組上鎖時，先解鎖才寫入
    const mod = CARD_MODULE[m.card!.kind];
    if (hidden.has(mod)) { askUnlock(mod, ''); return; }
    const r = confirmCard(sync, m.card!, m.id, { me: me?.id ?? null, meName: me?.displayName, seal: sealPersonal });
    if ('error' in r) {
      setErrors({ ...errors, [m.id]: r });
      append({ role: 'assistant', text: `${r.error}，請在卡片上修改後再確認。` });
      return;
    }
    mutate(r.mutation);
    clearError(m.id);
    updateCard(m.id, { ...m.card!, state: 'confirmed', result: r.result });
    // 採購確認後直接開「這次採購」看入庫結果
    if (r.result.href.startsWith('/purchase/')) { go(r.result.href); return; }
    // 確認卡的「復原」：軟刪除這次新增的資料（採購另有撤銷整筆）
    // ＃113：記帳後分類預算用了八成以上，管家提醒一句
    if ((m.card!.kind === 'entry' && m.card!.fields.entryType !== 'Income' && !m.card!.fields.personal) || m.card!.kind === 'billPaid') {
      const note = budgetNotice(persona, sync, m.card!.fields.category ?? 'other', m.card!.fields.date.slice(0, 7), Number(m.card!.fields.amount) || 0);
      if (note) setTimeout(() => append({ role: 'assistant', text: note }), 0);
    }
    const undo = mutations.undoCreates(r.mutation);
    toast.show({ message: r.result.text, onUndo: undo.ops.length ? async () => { await mutate(undo); patch(m.id, { card: { ...m.card!, state: 'cancelled' } }); } : undefined });
  };
  const cancel = (m: ChatMessage) => updateCard(m.id, { ...m.card!, state: 'cancelled' });
  const clear = () => { save([]); void photoCache.clear(); };

  return {
    msgs, busy, errors, mode, setMode, access, setAccess, deviceModel, ai, online, setOnline, sharedOnline, effOnline, onlineModel, providerName, loaded,
    toast, persona, personaLoaded, withPersona, unlockFor, setUnlockFor, send, sendPhoto, afterUnlock, answerConsent, confirm, cancel, updateCard, clearError, patch, append, clear, hidden,
  };
}
