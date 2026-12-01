import { ADDRESS_OPTIONS, PERSONA_LIMITS, withAddress } from '@home/shared';
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Chip, FormField } from '../components';
import { useTheme } from '../theme';
import { usePersona } from './usePersona';

/** ＃113 助手設定 → 管家語氣：開關、稱呼、家用口頭禪（只存在這台裝置，每位成員自己設定） */
export function PersonaSettingsSection() {
  const t = useTheme();
  const [p, save] = usePersona();
  const custom = !(ADDRESS_OPTIONS as readonly string[]).includes(p.address);
  const [nick, setNick] = useState(custom ? p.address : '');
  const [lines, setLines] = useState(p.customGreetings.join('、'));
  useEffect(() => { setLines(p.customGreetings.join('、')); if (!(ADDRESS_OPTIONS as readonly string[]).includes(p.address)) setNick(p.address); }, [p]);
  return (
    <View style={{ gap: t.space[2] }} testID="persona-settings">
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
        <View style={{ flex: 1 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>管家語氣</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>叫出來人時先打招呼，回覆開頭用管家口吻（{withAddress('「遵命。午餐 NT$ 150，請{您}過目。」', p.address)}）。錯誤、刪除、金鑰與安全相關不開玩笑。</Text>
        </View>
        <Switch value={p.on} onValueChange={(on) => void save({ ...p, on })} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="管家語氣" testID="persona-on" />
      </View>
      {p.on ? (
        <>
          <Text style={[t.type.label, { color: t.c.ink2 }]}>稱呼</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {ADDRESS_OPTIONS.map((a) => <Chip key={a} label={a} role="radio" selected={p.address === a} onPress={() => { setNick(''); void save({ ...p, address: a }); }} testID={`persona-address-${a}`} />)}
          </View>
          <FormField label="或用家裡的暱稱" value={nick} onChangeText={setNick} onBlur={() => nick.trim() && void save({ ...p, address: nick.trim() })} onSubmitEditing={() => nick.trim() && void save({ ...p, address: nick.trim() })} maxLength={PERSONA_LIMITS.address} placeholder="例：大小姐" testID="persona-nick" />
          <FormField label="家用口頭禪（招呼語，用頓號分隔）" value={lines} onChangeText={setLines} onBlur={() => void save({ ...p, customGreetings: lines.split(/[、,，\n]/) })} onSubmitEditing={() => void save({ ...p, customGreetings: lines.split(/[、,，\n]/) })} placeholder="例：阿福來也、在下聽候差遣" testID="persona-greetings" />
          <Text style={[t.type.caption, { color: t.c.muted }]}>只存在這台裝置，不會同步給家人。</Text>
        </>
      ) : null}
    </View>
  );
}
