import { TIMER_ASSET_KEYWORDS, TIMER_MAX, TIMER_PRESETS, timerLeft, todayTaipei } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { BackHeader, Button, Card, Chip, EmptyState, FormField, Notice, Screen, SwipeGroup, SwipeRow, useToast } from '../../components';
import { itemViews } from '../../modules/inventory/data';
import { isModuleOn } from '../../data/modules';
import { mutations } from '../../data/mutations';
import { cancelTimer, pushSupported, scheduleTimer } from '../../data/notifyPush';
import { useSession } from '../../data/session';
import { useModuleVisible } from '../../features/ModuleLock';
import { loadTimers, saveTimers, type RunningTimer } from '../../features/tools/store';
import { useTheme } from '../../theme';

/**
 * 計時器（#65 §6）：可同時多個；時間到發本機通知（網頁版只在畫面開著時倒數）。只存在這台手機。
 * 洗衣、烘衣自動連到名稱相符的使用中設備（可改），完成時可記一筆「使用一次」（設備紀錄，可復原）。
 */
export default function ToolTimers() {
  const t = useTheme();
  const toast = useToast();
  const [list, setList] = useState<RunningTimer[]>([]);
  const [now, setNow] = useState(Date.now());
  const [custom, setCustom] = useState('');
  const [label, setLabel] = useState('');
  const [noPerm, setNoPerm] = useState(false);
  const { sync, mutate } = useSession();
  // 倉管上鎖或未開啟：不連設備
  const visible = useModuleVisible();
  const invOk = isModuleOn(sync, 'inventory') && visible('inventory');
  const assets = useMemo(() => (invOk ? itemViews(sync).filter((i) => i.asset && i.asset.status === 'InUse') : []), [sync, invOk]);
  const assetFor = (key: string) => {
    const kw = TIMER_ASSET_KEYWORDS[key];
    return kw ? assets.find((a) => kw.some((k) => a.name.includes(k))) ?? null : null;
  };
  const assetName = (id: string | null | undefined) => (id ? assets.find((a) => a.asset!.id === id)?.name ?? null : null);
  useEffect(() => { void loadTimers().then(setList); }, []);
  const running = list.some((x) => x.endsAt > now);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  const update = (v: RunningTimer[]) => { setList(v); void saveTimers(v); };

  const start = async (name: string, minutes: number, assetId: string | null = null) => {
    if (!(minutes > 0 && minutes <= 24 * 60)) { toast.show({ message: '時間需介於 1 分鐘到 24 小時' }); return; }
    if (list.length >= TIMER_MAX) { toast.show({ message: `最多同時 ${TIMER_MAX} 個計時器` }); return; }
    const id = Crypto.randomUUID(), endsAt = Date.now() + minutes * 60_000;
    const notified = await scheduleTimer(id, endsAt, `${name}時間到`, `${minutes} 分鐘的計時結束了`).catch(() => false);
    if (pushSupported && !notified) setNoPerm(true);
    const next = [...list, { id, label: name, minutes, endsAt, notified, assetId }].sort((a, b) => a.endsAt - b.endsAt);
    update(next);
    setNow(Date.now());
    setCustom(''); setLabel('');
  };
  /** 完成並記一筆設備使用 */
  const finishWithUse = (x: RunningTimer) => {
    const a = assets.find((y) => y.asset!.id === x.assetId);
    if (!a) return remove(x, true);
    const m = mutations.assetUse(a.asset!, todayTaipei(), `${x.label} ${x.minutes} 分鐘`);
    if (typeof m === 'string') { toast.show({ message: m }); return remove(x, true); }
    mutate(m);
    update(list.filter((y) => y.id !== x.id));
    toast.show({ message: `已記錄「${a.name}」使用一次`, onUndo: async () => mutate(m.undo) });
  };
  const remove = (x: RunningTimer, done: boolean) => {
    const prev = list;
    void cancelTimer(x.id);
    update(list.filter((y) => y.id !== x.id));
    if (!done) {
      toast.show({
        message: `已取消「${x.label}」計時`,
        onUndo: x.endsAt > Date.now() ? async () => { await scheduleTimer(x.id, x.endsAt, `${x.label}時間到`, `${x.minutes} 分鐘的計時結束了`).catch(() => false); update(prev); } : undefined,
      });
    }
  };

  return (
    <Screen>
      <BackHeader title="計時器" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        {TIMER_PRESETS.map((p) => <Chip key={p.key} label={`${p.label} ${p.minutes} 分`} onPress={() => start(p.label, p.minutes, p.asset ? assetFor(p.key)?.asset!.id ?? null : null)} testID={`timer-preset-${p.key}`} />)}
      </View>
      <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'flex-end' }}>
        <View style={{ flex: 2 }}><FormField label="名稱（選填）" value={label} onChangeText={setLabel} placeholder="計時" testID="timer-label" /></View>
        <View style={{ flex: 1 }}><FormField label="分鐘" value={custom} onChangeText={setCustom} keyboardType="number-pad" testID="timer-minutes" /></View>
        <Button label="開始" size="sm" onPress={() => start(label.trim() || '計時', Number(custom))} disabled={!(Number(custom) > 0)} testID="timer-start" />
      </View>
      {noPerm ? <Notice tone="info" text="沒有通知權限，時間到只會在這個畫面開著時顯示；可到系統設定開啟通知" testID="timer-noperm" /> : null}
      {Platform.OS === 'web' ? <Notice tone="info" text="網頁版不會發通知，請讓這個畫面開著" testID="timer-web" /> : null}
      {!list.length ? <EmptyState icon="timer" text="點上面的常用時間或輸入分鐘開始計時" testID="timer-empty" /> : null}
      <SwipeGroup>
        {list.map((x) => {
          const left = timerLeft(x.endsAt, now);
          const done = left.sec === 0;
          return (
            <SwipeRow key={x.id} id={x.id} actions={[{ label: done ? '完成' : '取消', icon: done ? 'check' : 'close', onPress: () => remove(x, done) }]} testID={`timer-${x.id}`}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], borderWidth: 0 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.body, { color: t.c.ink }]}>{x.label}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{x.minutes} 分鐘{assetName(x.assetId) ? `・${assetName(x.assetId)}` : ''}</Text>
                </View>
                <Text style={[t.type.title, { color: done ? t.c.inventory : t.c.ink }]} accessibilityLiveRegion={done ? 'polite' : 'none'} testID="timer-left">{done ? '時間到' : left.text}</Text>
                {done && assetName(x.assetId) ? <Button label="記一次使用" size="sm" onPress={() => finishWithUse(x)} testID="timer-use" /> : null}
                {done ? <Button label="完成" size="sm" variant="secondary" onPress={() => remove(x, true)} testID="timer-done" /> : null}
              </Card>
            </SwipeRow>
          );
        })}
      </SwipeGroup>
    </Screen>
  );
}
