import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { MessagePushPrefs } from '@home/shared';
import { Card, Toggle, useToast } from '../components';
import { Icon } from '../components/Icon';
import { loadMessagePushPrefs, saveMessagePushPrefs } from '../data/messages';
import { useTheme } from '../theme';

/** 通知設定的「家庭訊息」（issue 104-A）：全家對話、私訊各自開關；只存在這台裝置 */
export function MessagePushSettings() {
  const t = useTheme();
  const toast = useToast();
  const [prefs, setPrefs] = useState<MessagePushPrefs | null>(null);
  useEffect(() => { void loadMessagePushPrefs().then(setPrefs); }, []);
  if (!prefs) return null;
  const set = (p: Partial<MessagePushPrefs>, msg: string) => {
    const prev = prefs, next = { ...prefs, ...p };
    setPrefs(next);
    void saveMessagePushPrefs(next);
    toast.show({ message: msg, onUndo: () => { setPrefs(prev); void saveMessagePushPrefs(prev); } });
  };
  const row = (label: string, hint: string, on: boolean, onChange: (v: boolean) => void, testID: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.body, { color: t.c.ink }]}>{label}</Text>
        <Text style={[t.type.caption, { color: t.c.muted }]}>{hint}</Text>
      </View>
      <Toggle value={on} onValueChange={onChange} accessibilityLabel={label} testID={testID} />
    </View>
  );
  const family = prefs.family !== false, direct = prefs.direct !== false;
  return (
    <Card style={{ gap: t.space[3] }} testID="ns-messages">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <Icon name="chat" size={20} color={t.c.ink2} />
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>家庭訊息</Text>
      </View>
      {row('全家對話', '家人在全家對話傳訊息時推播', family, (v) => set({ family: v }, v ? '已開啟全家對話推播' : '已關閉全家對話推播'), 'ns-msg-family')}
      {row('私訊', '家人私訊你時推播（不顯示內容）', direct, (v) => set({ direct: v }, v ? '已開啟私訊推播' : '已關閉私訊推播'), 'ns-msg-direct')}
      <Text style={[t.type.caption, { color: t.c.muted }]}>只影響這台裝置；勿擾時段延到結束後；關閉後一樣可以在首頁的訊息圖示看到未讀數</Text>
    </Card>
  );
}
