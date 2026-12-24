import { AUDIENCE_LABEL, CATEGORY_LABEL, DELIVERY_LABEL, NOTIFY_CATEGORIES, type Audience, type Delivery, type NotifyCategory, DEFAULT_EVENING } from '@home/shared';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Card, Chip, FormField, SegmentedControl, useToast, Toggle } from '../components';
import { prefsOf, rulesOf } from '../data/notifications';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { useTheme } from '../theme';
import { NOTIFY_ICON } from '../features/icons';
import { Icon } from '../components/Icon';
import { SuggestSettings } from '../features/SuggestSettings';
import { MessagePushSettings } from '../features/MessagePushSettings';
import { MODULE_UI } from '../modules/ui';

const LEAD_HINT: Partial<Record<NotifyCategory, string>> = { Expiry: '到期前幾天', Maintenance: '保養日前幾天', Todo: '到期前幾天（0＝當天）', Vehicle: '稅費、保險、驗車前幾天', Loan: '親友借用歸還日前幾天' };

/** 通知設定：個人的通知方式、勿擾、摘要時間；家庭規則（誰收到、提前天數）只有管理者能改 */
export default function NotificationSettings() {
  const t = useTheme();
  const toast = useToast();
  const { sync, me, mutate } = useSession();
  const rules = rulesOf(sync);
  const prefs = me ? prefsOf(sync, me.id) : null;
  const admin = me?.role === 'Admin';
  const [quiet, setQuiet] = useState(true);
  const [from, setFrom] = useState('22:00');
  const [to, setTo] = useState('07:00');
  const [digest, setDigest] = useState('08:00');
  const [evening, setEvening] = useState(DEFAULT_EVENING);
  const [error, setError] = useState<string>();
  const [lead, setLead] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!prefs) return;
    setQuiet(prefs.settings.quietFrom != null);
    setFrom(prefs.settings.quietFrom ?? '22:00');
    setTo(prefs.settings.quietTo ?? '07:00');
    setDigest(prefs.settings.digestTime);
    setEvening(prefs.settings.eveningTime ?? DEFAULT_EVENING);
  }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!me || !prefs) return null;

  const setDelivery = (c: NotifyCategory, d: Delivery) => { mutate(mutations.saveNotifyPref(me.id, c, d)); toast.show({ message: `「${CATEGORY_LABEL[c]}」改為${DELIVERY_LABEL[d]}` }); };
  const setRule = (c: NotifyCategory, p: { audience?: Audience; leadDays?: number | null }) => {
    const m = mutations.saveNotifyRule(me.role, c, { audience: p.audience ?? rules[c].audience, leadDays: p.leadDays !== undefined ? p.leadDays : rules[c].leadDays });
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: `已更新「${CATEGORY_LABEL[c]}」規則，下一次提醒即生效` });
  };
  // issue 220：時間改完（失焦、切換勿擾）就存，不用按鈕；提示列可復原
  const saveTimes = (next: Partial<{ quiet: boolean; from: string; to: string; digest: string; evening: string }> = {}) => {
    const v = { quiet, from, to, digest, evening, ...next };
    const st = { quietFrom: v.quiet ? v.from : null, quietTo: v.quiet ? v.to : null, digestTime: v.digest, eveningTime: v.evening };
    const prev = prefs.settings;
    if (st.quietFrom === prev.quietFrom && st.quietTo === prev.quietTo && st.digestTime === prev.digestTime && st.eveningTime === (prev.eveningTime ?? DEFAULT_EVENING)) return setError(undefined);
    const m = mutations.saveNotifySettings(me.id, st);
    if (typeof m === 'string') return setError(m);
    setError(undefined);
    mutate(m);
    toast.show({
      message: '已更新通知時間',
      onUndo: async () => {
        const r = mutations.saveNotifySettings(me.id, { quietFrom: prev.quietFrom, quietTo: prev.quietTo, digestTime: prev.digestTime, eveningTime: prev.eveningTime ?? DEFAULT_EVENING });
        if (typeof r === 'string') return;
        mutate(r);
        setQuiet(prev.quietFrom != null); setFrom(prev.quietFrom ?? '22:00'); setTo(prev.quietTo ?? '07:00'); setDigest(prev.digestTime); setEvening(prev.eveningTime ?? DEFAULT_EVENING);
      },
    });
  };
  const applyLead = (c: NotifyCategory) => {
    if (lead[c] == null || lead[c] === '' || Number(lead[c]) === rules[c].leadDays) return;
    setRule(c, { leadDays: Number(lead[c]) });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: 60, gap: t.space[4] }}>
        <BackHeader title="通知設定" />
        <Card style={{ gap: t.space[3] }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>時間（只影響你）</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <Toggle value={quiet} onValueChange={(v) => { setQuiet(v); saveTimes({ quiet: v }); }} accessibilityLabel="勿擾時段" testID="ns-quiet" />
            <Text style={[t.type.control, { color: t.c.ink, flex: 1 }]}>勿擾時段（只累積，不推播）</Text>
          </View>
          {quiet ? (
            <View style={{ flexDirection: 'row', gap: t.space[3] }}>
              <View style={{ flex: 1 }}><FormField label="開始" value={from} onChangeText={setFrom} onBlur={() => saveTimes()} placeholder="22:00" maxLength={5} testID="ns-from" /></View>
              <View style={{ flex: 1 }}><FormField label="結束" value={to} onChangeText={setTo} onBlur={() => saveTimes()} placeholder="07:00" maxLength={5} testID="ns-to" /></View>
            </View>
          ) : null}
          <FormField label="每日摘要時間" value={digest} onChangeText={setDigest} onBlur={() => saveTimes()} placeholder="08:00" maxLength={5} error={error} hint="「每日摘要」的通知合併成一則；「明天再提醒」也延到這個時間" testID="ns-digest" />
          <FormField label="前一天晚上提醒時間" value={evening} onChangeText={setEvening} onBlur={() => saveTimes()} placeholder={DEFAULT_EVENING} maxLength={5} hint="待辦、行程選「前一天晚上」提醒時，在這個時間推播" testID="ns-evening" />
          <Text style={[t.type.caption, { color: t.c.muted }]}>改完離開欄位就會儲存</Text>
        </Card>

        <SuggestSettings />
        <MessagePushSettings />
        {MODULE_UI.map((m) => (m.NotificationSettings ? <m.NotificationSettings key={m.key} /> : null))}

        <Text style={[t.type.caption, { color: t.c.muted }]}>{admin ? '你是管理者，可以設定每類通知「誰收到」與提前天數（全家適用）。' : '「誰收到」與提前天數由管理者設定。'}</Text>
        {NOTIFY_CATEGORIES.map((c) => (
          <Card key={c} style={{ gap: t.space[3] }} testID={`ns-${c}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Icon name={NOTIFY_ICON[c]} size={20} color={t.c.ink2} />
              <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{CATEGORY_LABEL[c]}</Text>
            </View>
            <SegmentedControl value={prefs.delivery[c]} onChange={(d) => setDelivery(c, d)} options={(['Push', 'Digest', 'Off'] as const).map((d) => ({ value: d, label: DELIVERY_LABEL[d] }))} testID={`ns-delivery-${c}`} />
            {admin ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap' }}>
                <Text style={[t.type.control, { color: t.c.ink2 }]}>誰收到</Text>
                {(['All', 'Owner', 'Admin'] as const).map((a) => <Chip key={a} role="radio" label={AUDIENCE_LABEL[a]} selected={rules[c].audience === a} onPress={() => setRule(c, { audience: a })} testID={`ns-aud-${c}-${a}`} />)}
              </View>
            ) : (
              <Text style={[t.type.control, { color: t.c.ink2 }]} testID={`ns-aud-${c}`}>誰收到：{AUDIENCE_LABEL[rules[c].audience]}</Text>
            )}
            {rules[c].leadDays != null ? (
              admin ? (
                <FormField label={LEAD_HINT[c] ?? '提前天數'} value={lead[c] ?? String(rules[c].leadDays)} onChangeText={(v) => setLead({ ...lead, [c]: v.replace(/\D/g, '') })} onBlur={() => applyLead(c)} keyboardType="number-pad" testID={`ns-lead-${c}`} />
              ) : <Text style={[t.type.caption, { color: t.c.muted }]}>{LEAD_HINT[c]}：{rules[c].leadDays} 天</Text>
            ) : null}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
