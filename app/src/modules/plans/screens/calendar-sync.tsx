import { DEFAULT_CAL_SYNC, type CalSyncPrefs } from '@home/shared';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, BottomSheet, Button, Card, ConfirmDialog, Notice, Section, useToast, Toggle } from '../../../components';
import { Icon } from '../../../components/Icon';
import { exportIcsText, loadCalPrefs, runCalendarSync, saveCalPrefs, stopCalendarSync } from '../calendarSync';
import { calendarPermission, calendarSupported, writableCalendars, type DeviceCal } from '../../../data/deviceCalendar';
import { useSession } from '../../../data/session';
import { ThemeProvider, useTheme } from '../../../theme';

const TOGGLES: Array<{ key: 'plans' | 'anniversaries' | 'trips' | 'bookings'; label: string; hint?: string }> = [
  { key: 'plans', label: '行程', hint: '我的與全家的（不含待辦）' },
  { key: 'anniversaries', label: '紀念日' },
  { key: 'trips', label: '預約採購' },
  { key: 'bookings', label: '車輛預約', hint: '只寫我自己的預約' },
];

/**
 * 同步到手機月曆（#80 ④）：單向寫入手機內建月曆（例：Google 帳號的「家庭」月曆），由手機同步到雲端；
 * 權限只在開啟時請求；設定與對照表只存在這台手機。網頁版改為匯出 .ics。
 */
export default function CalendarSyncScreen() {
  return (
    <ThemeProvider module="plans">
      <CalendarSync />
    </ThemeProvider>
  );
}

function CalendarSync() {
  const t = useTheme();
  const toast = useToast();
  const { sync, me, household } = useSession();
  const [prefs, setPrefs] = useState<CalSyncPrefs>(DEFAULT_CAL_SYNC);
  const [pick, setPick] = useState<DeviceCal[] | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  useEffect(() => { void loadCalPrefs().then(setPrefs); }, []);
  const update = async (p: CalSyncPrefs) => { setPrefs(p); await saveCalPrefs(p); };

  const turnOn = async () => {
    // 只在使用者開啟同步時請求月曆權限
    if (!(await calendarPermission(true))) return toast.show({ message: '沒有月曆權限，請到系統設定允許後再試' });
    const cals = await writableCalendars();
    if (!cals.length) return toast.show({ message: '手機上沒有可以寫入的月曆，請先在手機加入 Google 帳號' });
    setPick(cals);
  };
  const choose = async (c: DeviceCal) => {
    setPick(null);
    const next = { ...prefs, enabled: true, calendarId: c.id, calendarTitle: c.account ? `${c.account}・${c.title}` : c.title };
    await update(next);
    if (me && household) {
      const r = await runCalendarSync(sync, me.id, household.id, next);
      toast.show({ message: r ? `已開啟同步，寫入 ${r.created} 個行程` : '已開啟同步' });
    }
  };
  const turnOff = async (remove: boolean) => {
    setConfirmOff(false);
    const n = household ? await stopCalendarSync(household.id, remove) : 0;
    await update({ ...prefs, enabled: false });
    toast.show({ message: remove ? `已關閉同步，刪除 ${n} 個月曆事件` : '已關閉同步，已寫入的事件保留在月曆' });
  };
  const exportIcs = () => {
    if (!me) return;
    const { text, count } = exportIcsText(sync, me.id, prefs);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lairen-family.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    toast.show({ message: `已匯出 ${count} 個行程（.ics）` });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.plansBg }}>
      <View style={{ paddingHorizontal: t.space[4], paddingTop: t.space[6] }}><BackHeader title="同步到手機月曆" /></View>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingBottom: 120, gap: t.space[3] }} testID="calendar-sync">
        {!calendarSupported ? (
          <Notice tone="info" testID="cal-web-notice" text="網頁版不能寫入手機月曆。可以匯出 .ics 檔，再匯入 Google 月曆或其他月曆。" />
        ) : (
          <Card testID="cal-main">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Icon name="calendarSync" size={22} color={t.c.plansStrong} />
              <View style={{ flex: 1 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>寫入這台手機的月曆</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]} testID="cal-target">{prefs.enabled ? prefs.calendarTitle ?? '已選月曆' : '尚未開啟'}</Text>
              </View>
              <Toggle value={prefs.enabled} onValueChange={(v) => (v ? void turnOn() : setConfirmOff(true))} accessibilityLabel="寫入這台手機的月曆" testID="cal-enable" />
            </View>
            {prefs.enabled ? <Pressable accessibilityRole="button" onPress={() => void turnOn()} hitSlop={8} testID="cal-change"><Text style={[t.type.control, { color: t.accent }]}>更換月曆</Text></Pressable> : null}
          </Card>
        )}

        <Section title={calendarSupported ? '要同步的項目' : '要匯出的項目'} testID="cal-items">
          {TOGGLES.map((x) => (
            <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: t.space[1] }}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>{x.label}</Text>
                {x.hint ? <Text style={[t.type.caption, { color: t.c.muted }]}>{x.hint}</Text> : null}
              </View>
              <Toggle value={prefs[x.key]} onValueChange={(v) => void update({ ...prefs, [x.key]: v })} accessibilityLabel={x.label} testID={`cal-${x.key}`} />
            </View>
          ))}
          {calendarSupported ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: t.space[1] }}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>在家庭計劃月曆顯示手機月曆的行程</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>只顯示、不存進 App，也不會同步給家人</Text>
              </View>
              <Toggle value={prefs.showExternal} onValueChange={async (v) => { if (v && !(await calendarPermission(true))) return; void update({ ...prefs, showExternal: v }); }} accessibilityLabel="在家庭計劃月曆顯示手機月曆的行程" testID="cal-external" />
            </View>
          ) : null}
        </Section>

        {!calendarSupported ? <Button label="匯出 .ics" icon="calendar" onPress={exportIcs} block testID="cal-export" /> : null}

        <Text style={[t.type.caption, { color: t.c.muted }]}>
          {calendarSupported
            ? '標題會存進你選的月曆帳號（例如 Google 帳號），由手機同步到雲端。只會從 App 寫入：App 新增、修改、刪除時跟著更新；在月曆上修改不會改到 App。每台手機各自開啟，對照表只存在這台手機。'
            : '匯出的 .ics 檔含行程標題與時間，匯入後由該月曆服務保存；之後 App 的修改不會自動更新，需要時再匯出一次。'}
        </Text>
      </ScrollView>

      <BottomSheet visible={!!pick} onClose={() => setPick(null)} title="選擇要寫入的月曆" testID="cal-pick">
        <View style={{ gap: t.space[2] }}>
          {(pick ?? []).map((c) => (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => void choose(c)} testID={`cal-pick-${c.id}`} style={{ padding: t.space[3], borderRadius: t.radius.md, borderWidth: 1, borderColor: prefs.calendarId === c.id ? t.accent : t.c.border, backgroundColor: t.c.surface }}>
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{c.title}</Text>
              {c.account ? <Text style={[t.type.caption, { color: t.c.muted }]}>{c.account}</Text> : null}
            </Pressable>
          ))}
          <Text style={[t.type.caption, { color: t.c.muted }]}>建議選 Google 帳號裡專用的月曆（例如「家庭」），方便日後整批管理。</Text>
        </View>
      </BottomSheet>

      <ConfirmDialog
        visible={confirmOff}
        title="關閉同步到手機月曆？"
        message="要一併刪除已寫入手機月曆的事件嗎？"
        confirmLabel="刪除事件"
        alternative={{ label: '保留事件', onPress: () => void turnOff(false) }}
        onConfirm={() => void turnOff(true)}
        onCancel={() => setConfirmOff(false)}
      />
    </SafeAreaView>
  );
}
