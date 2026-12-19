import {
  markHandled, maskSuggestions, muteKind, pruneSuggestMemory, snooze, snoozeChoices, snoozeUntil, SNOOZE_LABEL, SUGGEST_KIND_LABEL, SUGGEST_MAX_CARDS, todayTaipei, unmarkHandled, unsnooze, visibleSuggestions,
  type LifeTip, type Suggestion, type SuggestAction, type SuggestKind, type SuggestMemory, type SuggestPrefs, type LockedSuggestGroup,
} from '@home/shared';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, Button, type ToastOptions } from '../components';
import { Icon, type IconName } from '../components/Icon';
import { loanSources } from '../modules/inventory/circles';
import { lockName, type LockKey } from '../data/moduleLock';
import { onLifeChange } from '../modules/life/data';
import { prefsOf } from '../data/notifications';
import { useSession } from '../data/session';
import {
  DEFAULT_SUGGEST_PREFS, EMPTY_SUGGEST_MEMORY, loadLifeSuggestInput, loadSuggestMemory, loadSuggestPrefs, NO_LIFE, onSuggestMemory, onSuggestPrefs, saveSuggestMemory, saveSuggestPrefs, suggestionsFor, type LifeSuggestInput,
} from '../data/suggest';
import { runSuggestAction } from '../data/suggestActions';
import { useTheme } from '../theme';
import { useModuleLocks } from './AppLock';
import { useBillCalendarTick } from '../modules/ledger/components/useBillCalendar';
import { useCircles } from '../modules/inventory/components/circles/useCircles';
import { LifeTipSheet } from '../modules/life/components/LifeTipSheet';
import { ModuleUnlockSheet } from './ModuleLock';

const KIND_ICON: Record<SuggestKind, IconName> = { stock: 'lowStock', expiry: 'expiry', care: 'service', budget: 'budget', bill: 'tax', vehicle: 'car', plan: 'todo', life: 'weather', loan: 'family' };

/**
 * 主動提醒（＃109）：這台裝置目前的建議（已套用「已處理／稍後／不要再提醒」與上鎖遮蔽）。
 * 設定與紀錄只存在裝置；生活資訊只讀快取。
 */
export function useSuggestions() {
  const { sync, me, household, openPrivate } = useSession();
  const calTick = useBillCalendarTick();
  const { hidden } = useModuleLocks();
  const { circles, cache } = useCircles();
  const [prefs, setPrefs] = useState<SuggestPrefs>(DEFAULT_SUGGEST_PREFS);
  const [mem, setMem] = useState<SuggestMemory>(EMPTY_SUGGEST_MEMORY);
  const [life, setLife] = useState<LifeSuggestInput>(NO_LIFE);
  const [now, setNow] = useState(() => Date.now());
  const memRef = useRef(mem);
  memRef.current = mem;
  useEffect(() => { void loadSuggestPrefs().then(setPrefs); return onSuggestPrefs(setPrefs); }, []);
  useEffect(() => {
    if (!household || !me) return;
    void loadSuggestMemory(household.id, me.id).then(setMem);
    return onSuggestMemory(setMem);
  }, [household?.id, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // 稍後提醒到時間要重新出現：每分鐘重算一次
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(id); }, []);
  const visibleFn = useCallback((k: LockKey) => !hidden.has(k), [hidden]);
  useEffect(() => {
    let alive = true;
    const load = () => void loadLifeSuggestInput(sync, me?.id ?? null, visibleFn).then((v) => alive && setLife(v));
    load();
    const off = onLifeChange(load);
    return () => { alive = false; off(); };
  }, [sync, me?.id, visibleFn]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => (me ? suggestionsFor(sync, me, now, loanSources(sync, circles, cache), life, !hidden.has('plans'), openPrivate) : []), [sync, me, now, circles, cache, life, hidden, openPrivate, calTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => visibleSuggestions(all, prefs, mem, now), [all, prefs, mem, now]);
  // 個人帳：目前的建議來源只有共用帳，個人的（發票中獎含個人發票）依家計簿是否解鎖
  const masked = useMemo(() => maskSuggestions(list, hidden, !hidden.has('ledger')), [list, hidden]);

  const writeMem = useCallback((next: SuggestMemory) => {
    setMem(next);
    if (household && me) void saveSuggestMemory(household.id, me.id, next).catch(() => 0);
  }, [household, me]);
  // 清理過期紀錄（不影響畫面）
  useEffect(() => {
    if (!all.length && !Object.keys(mem.handled).length) return;
    const next = pruneSuggestMemory(mem, new Set(all.map((s) => s.key)), todayTaipei(new Date(now)), now);
    if (JSON.stringify(next) !== JSON.stringify(mem)) writeMem(next);
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const writePrefs = useCallback((next: SuggestPrefs) => { setPrefs(next); void saveSuggestPrefs(next).catch(() => 0); }, []);
  const times = me ? prefsOf(sync, me.id).settings : undefined;

  return {
    all, list, shown: masked.shown, locked: masked.locked, prefs, mem, now, life, times,
    handle: (key: string) => writeMem(markHandled(memRef.current, key, todayTaipei())),
    unhandle: (key: string) => writeMem(unmarkHandled(memRef.current, key)),
    snooze: (key: string, until: number) => writeMem(snooze(memRef.current, key, until)),
    unsnooze: (key: string) => writeMem(unsnooze(memRef.current, key)),
    mute: (kind: SuggestKind, on = true) => writePrefs(muteKind(prefs, kind, on)),
    setPrefs: writePrefs,
  };
}

/**
 * 建議卡：今天頁頂端與「來人」面板空白時（最多 3 張，依急迫度）。
 * 主要動作一鍵處理（mutations，提示列「已…・復原」）；「稍後」開面板：今晚、明天、不要再提醒這類、不用了。
 * 上鎖模組只寫「家計簿有 1 則建議」，解鎖後才顯示內容。
 */
type SuggestCardsProps = { show: (o: ToastOptions) => void; onNavigate?: (href: string) => void; max?: number; testID?: string; title?: boolean; skip?: (s: Suggestion) => boolean };
export type SuggestionsState = ReturnType<typeof useSuggestions>;

export function SuggestCards(props: SuggestCardsProps) {
  const sg = useSuggestions();
  return <SuggestCardsView {...props} sg={sg} />;
}

/** #63 今天頁：與待處理共用同一份建議（待處理不重複列出已顯示成建議卡的來源） */
export function SuggestCardsView({ sg, show, onNavigate, max = SUGGEST_MAX_CARDS, testID = 'suggest-cards', title = true, skip }: SuggestCardsProps & { sg: SuggestionsState }) {
  const t = useTheme();
  const router = useRouter();
  const { sync, me, mutate, openPrivate, sealPrivate } = useSession();
  const [menu, setMenu] = useState<Suggestion | null>(null);
  const [tip, setTip] = useState<LifeTip | null>(null);
  const [unlock, setUnlock] = useState<LockKey | null>(null);
  const go = onNavigate ?? ((href: string) => router.push(href as never));
  const cards = (skip ? sg.shown.filter((x) => !skip(x)) : sg.shown).slice(0, max);
  if (!cards.length && !sg.locked.length) return null;

  const act = (s: Suggestion, a: SuggestAction) => {
    const r = runSuggestAction(sync, s, a, me?.id ?? null, todayTaipei(), mutate, { open: openPrivate, seal: sealPrivate });
    if (typeof r === 'string') { show({ message: r }); return; }
    if (r.kind === 'open') { go(r.href); return; }
    if (r.kind === 'tip') { setTip(s.tip ?? null); return; }
    sg.handle(s.key);
    show({ message: r.message, onUndo: () => { mutate(r.undo); sg.unhandle(s.key); } });
  };
  const later = (s: Suggestion, until: number, label: string) => {
    setMenu(null);
    sg.snooze(s.key, until);
    show({ message: `已改到${label}提醒「${s.title}」`, onUndo: () => sg.unsnooze(s.key) });
  };
  const muteKind = (s: Suggestion) => {
    setMenu(null);
    sg.mute(s.kind);
    show({ message: `已關閉「${SUGGEST_KIND_LABEL[s.kind]}」建議，可在通知設定恢復`, onUndo: () => sg.mute(s.kind, false) });
  };
  const dismiss = (s: Suggestion) => {
    setMenu(null);
    sg.handle(s.key);
    show({ message: `已移除建議「${s.title}」`, onUndo: () => sg.unhandle(s.key) });
  };

  return (
    <View style={{ gap: t.space[2] }} testID={testID}>
      {title ? <Text style={[t.type.label, { color: t.c.ink2 }]}>建議</Text> : null}
      {cards.map((s) => (
        <View key={s.key} testID={`suggest-${s.kind}`} accessibilityLabel={`建議：${s.title}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, padding: t.space[3], gap: t.space[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
            <View style={{ width: 36, height: 36, borderRadius: t.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: t.accentTint }}>
              <Icon name={KIND_ICON[s.kind]} size={20} color={t.c.inventoryStrong} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]} testID="suggest-title">{s.title}</Text>
              {s.body ? <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={2}>{s.body}</Text> : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap' }}>
            {s.actions.map((a, i) => (
              <Button key={a.type + i} label={a.label} size="sm" variant={i === 0 ? 'primary' : 'outline'} onPress={() => act(s, a)} testID={`suggest-action-${a.type}`} />
            ))}
            <View style={{ flex: 1 }} />
            <Pressable accessibilityRole="button" onPress={() => setMenu(s)} hitSlop={8} testID="suggest-later" style={{ minHeight: t.size.touch, justifyContent: 'center', paddingHorizontal: t.space[2] }}>
              <Text style={[t.type.control, { color: t.c.ink2 }]}>稍後</Text>
            </Pressable>
          </View>
        </View>
      ))}
      {sg.locked.map((g) => <LockedRow key={g.module} g={g} onUnlock={g.module === 'personal' ? undefined : () => setUnlock(g.module as LockKey)} />)}

      <BottomSheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.title ?? ''} testID="suggest-menu">
        {menu ? (
          <View style={{ gap: t.space[2] }}>
            {snoozeChoices(Date.now(), sg.times).map((c) => (
              <Button key={c} label={`${SNOOZE_LABEL[c]}再提醒`} variant="outline" block onPress={() => later(menu, snoozeUntil(c, Date.now(), sg.times), SNOOZE_LABEL[c])} testID={`suggest-snooze-${c}`} />
            ))}
            <Button label="不用了，移除這張" variant="secondary" block onPress={() => dismiss(menu)} testID="suggest-dismiss" />
            <Button label={`不要再提醒「${SUGGEST_KIND_LABEL[menu.kind]}」`} variant="danger-outline" block onPress={() => muteKind(menu)} testID="suggest-mute" />
          </View>
        ) : null}
      </BottomSheet>
      <LifeTipSheet tip={tip} forecast={sg.life.forecast} onClose={() => setTip(null)} />
      {unlock ? <ModuleUnlockSheet lockKey={unlock} onClose={() => setUnlock(null)} onUnlocked={() => setUnlock(null)} /> : null}
    </View>
  );
}

function LockedRow({ g, onUnlock }: { g: LockedSuggestGroup; onUnlock?: () => void }) {
  const t = useTheme();
  const name = g.module === 'personal' ? '個人帳' : lockName(g.module as LockKey);
  return (
    <View testID="suggest-locked" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], backgroundColor: t.c.surfaceSubtle, borderRadius: t.radius.lg, padding: t.space[3] }}>
      <Icon name="key" size={18} color={t.c.ink2} />
      <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>{name}有 {g.count} 則建議・已上鎖</Text>
      {onUnlock ? <Button label="解鎖" size="sm" variant="outline" onPress={onUnlock} testID="suggest-unlock" /> : null}
    </View>
  );
}
