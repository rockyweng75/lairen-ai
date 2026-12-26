import { PET_WALK_MIN_MS, petWalkDistance, petWalkMinutes, type PetWalkSession } from '@home/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useToast } from '../../../components';
import { useSession } from '../../../data/session';
import { petMutations } from '../mutations';
import { askActivityPermission, beginWalk, bgWalkSupported, checkWalk, endWalk, loadWalk, onWalk, saveWalk } from '../walk';
import { hideWalkNotice, onWalkHome, showWalkNotice, takeWalkHome } from '../walkNotify';

/** 結束時間的台北日期（自動結束可能在前一天） */
const dayOf = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);

/**
 * issue 284 背景散步（寵物頁）：去散步、回家、App 回到前景時讀一次計步器判斷自動結束、通知上的「回家」。
 * onDone：記錄後顯示散步日記卡。
 */
export function usePetWalk(o: { enabled: boolean; petName: string | null; today: string; onDone: (w: { steps: number; minutes: number; balls: number; distance?: string }) => void }) {
  const toast = useToast();
  const { sync, mutate, me } = useSession();
  const [walk, setWalk] = useState<PetWalkSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const supported = bgWalkSupported();
  const ending = useRef(false);
  const latest = useRef({ sync, me, o });
  latest.current = { sync, me, o };

  useEffect(() => {
    void loadWalk().then(setWalk);
    return onWalk(setWalk);
  }, []);
  // 散步中每分鐘更新「N 分鐘」
  useEffect(() => {
    if (!walk) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [walk]);

  const finish = useCallback(async (s: PetWalkSession, end: number, auto: boolean) => {
    if (ending.current) return;
    ending.current = true;
    try {
      const r = await endWalk(s, end);
      await saveWalk(null);
      void hideWalkNotice();
      const { sync: st, me: who, o: cur } = latest.current;
      if (end - s.start < PET_WALK_MIN_MS) { toast.show({ message: '散步不到 1 分鐘，沒有記錄' }); return; }
      const m = petMutations.recordPetWalk(st, who?.id ?? null, { steps: r.steps, minutes: r.minutes, date: dayOf(end), meters: r.meters }, cur.today);
      if (typeof m === 'string') { toast.show({ message: m }); return; }
      mutate(m);
      const dist = petWalkDistance(r.meters, r.estimated);
      const note = r.partial ? '・這次步數不完整（散步中重開機）' : auto ? '・1 小時沒走動，自動回家' : '';
      toast.show({ message: `已記錄散步 ${r.steps.toLocaleString('en-US')} 步${dist ? `・${dist}` : ''}${note}`, onUndo: async () => mutate(petMutations.deletePetWalk(m.ids!.id)) });
      cur.onDone({ steps: r.steps, minutes: r.minutes, balls: s.balls, ...(dist ? { distance: dist } : {}) });
    } finally {
      ending.current = false;
    }
  }, [mutate, toast]);

  // 打開寵物頁、App 回到前景：按過通知的「回家」就結束；否則讀一次計步器看要不要自動結束
  const resume = useCallback(async () => {
    const s = await loadWalk();
    if (!s) return;
    if (await takeWalkHome()) { await finish(s, Date.now(), false); return; }
    const { s: next, autoEnd } = await checkWalk(s);
    if (autoEnd != null) await finish(next, autoEnd, true);
  }, [finish]);
  useFocusEffect(useCallback(() => { void resume(); }, [resume]));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void resume(); });
    const off = onWalkHome(() => { void loadWalk().then((s) => (s ? finish(s, Date.now(), false) : undefined)); });
    return () => { sub.remove(); off(); };
  }, [resume, finish]);

  const start = async () => {
    if (!o.enabled || !supported || walk) return;
    if (!(await askActivityPermission())) { toast.show({ message: '沒有「體能活動」權限，無法計步；請到系統設定開啟' }); return; }
    const s = await beginWalk();
    void showWalkNotice(o.petName, s.start);
    toast.show({ message: '已出門散步；手機可以關螢幕放口袋，回來按「回家」' });
  };
  const home = () => { if (walk) void finish(walk, Date.now(), false); };

  return { supported, walk, minutes: walk ? petWalkMinutes(walk, now) : 0, start, home };
}
