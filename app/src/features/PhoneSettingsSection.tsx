import { useCallback, useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { DEFAULT_PHONE_NORMAL, normalFromState, type PhoneNormal, type PhonePermission, type PhoneState } from '@home/shared';
import { Button } from '../components';
import { loadPhoneNormal, openPhonePanel, permissionPanel, phoneSupported, readPhoneState, savePhoneNormal, setDeclined } from '../data/phoneSettings';
import { useTheme } from '../theme';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 正常值的說明（設定頁與測試共用） */
export function normalLines(n: PhoneNormal): Array<{ label: string; value: string }> {
  return [
    { label: '正常的音量', value: `鈴聲 ${pct(n.ringVolume)}・媒體 ${pct(n.mediaVolume)}` },
    { label: '正常的亮度', value: n.brightness === 'auto' ? '自動亮度' : pct(n.brightness) },
    { label: '正常的字大小', value: n.fontScale == null ? '不檢查（記下現在的設定後才查）' : pct(n.fontScale) },
    { label: '螢幕自動旋轉', value: n.autoRotate ? '平常開著' : '平常關閉' },
  ];
}

/**
 * ＃289 助手設定 →「手機設定小幫手」：家人幫長輩記下正常的設定、打開兩個特殊權限。
 * 只存在這台裝置，不同步、不寫變更紀錄。沒有原生模組（網頁、iPhone）時不顯示。
 */
export function PhoneSettingsSection() {
  const t = useTheme();
  const [normal, setNormal] = useState<PhoneNormal>(DEFAULT_PHONE_NORMAL);
  const [state, setState] = useState<PhoneState | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const supported = phoneSupported();

  const refresh = useCallback(async () => {
    const [n, s] = await Promise.all([loadPhoneNormal(), readPhoneState()]);
    setNormal(n);
    setState(s);
    // 使用者自己到設定頁打開了：清掉「已拒絕」，之後又能直接調
    if (s?.canWriteSettings) await setDeclined('writeSettings', false);
    if (s?.canDnd) await setDeclined('dnd', false);
  }, []);

  useEffect(() => {
    if (!supported) return;
    void refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh(); });
    return () => sub.remove();
  }, [supported, refresh]);

  if (!supported) return null;

  const useCurrent = async () => {
    const s = await readPhoneState();
    if (!s) { setNote('讀不到這支手機的設定。'); return; }
    const next = normalFromState(s, normal);
    await savePhoneNormal(next);
    setNormal(next);
    setNote('已記下現在的設定。');
  };
  const reset = async () => {
    await savePhoneNormal(null);
    setNormal(DEFAULT_PHONE_NORMAL);
    setNote('已改回預設值。');
  };
  const perm = (p: PhonePermission, label: string, desc: string, granted: boolean | undefined) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }} testID={`phone-perm-${p}`}>
      <View style={{ flex: 1 }}>
        <Text style={[t.type.body, { color: t.c.ink }]}>{label}</Text>
        <Text style={[t.type.caption, { color: granted ? t.c.inventory : t.c.muted }]}>{granted ? '已允許' : desc}</Text>
      </View>
      {granted ? null : <Button size="sm" variant="outline" label="前往允許" onPress={() => openPhonePanel(permissionPanel(p))} testID={`phone-perm-${p}-open`} />}
    </View>
  );

  return (
    <View style={{ gap: t.space[2] }} testID="phone-settings">
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>手機設定小幫手</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>說「手機沒聲音」「螢幕好暗」「手機怪怪的」，助手會檢查並調回正常的設定。可以先幫家人把手機調好，再按「用現在的設定當正常值」。</Text>
      {normalLines(normal).map((l) => (
        <View key={l.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[3] }}>
          <Text style={[t.type.body, { color: t.c.ink2 }]}>{l.label}</Text>
          <Text style={[t.type.body, { color: t.c.ink, flexShrink: 1, textAlign: 'right' }]}>{l.value}</Text>
        </View>
      ))}
      <Button label="用現在的設定當正常值" size="md" onPress={() => void useCurrent()} testID="phone-normal-current" />
      <Button label="改回預設值" size="sm" variant="secondary" onPress={() => void reset()} testID="phone-normal-reset" />
      {note ? <Text style={[t.type.caption, { color: t.c.inventory }]} testID="phone-normal-note">{note}</Text> : null}
      {perm('writeSettings', '允許調整亮度與旋轉', '要另外開 Android「修改系統設定」權限；沒開時只引導', state?.canWriteSettings)}
      {perm('dnd', '允許關掉勿擾', '要另外開「勿擾權限」；沒開時只引導', state?.canDnd)}
      <Text style={[t.type.caption, { color: t.c.muted }]}>只存在這台手機，不同步給家人，也不會送出。</Text>
    </View>
  );
}
