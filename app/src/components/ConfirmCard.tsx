import { Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';

export interface ConfirmField { key: string; label: string; value: string; keyboard?: 'default' | 'number-pad' | 'decimal-pad'; error?: string; placeholder?: string }

/**
 * AI 整理出的待確認卡片（design/components/ConfirmCard）：
 * 待確認可改欄位，按「確認寫入」才寫；已寫入顯示連結；已取消不寫入任何資料。
 */
export function ConfirmCard({ title, state, fields, effects, extra, onChange, onConfirm, onCancel, result, onOpen, testID }: {
  title: string;
  state: 'pending' | 'confirmed' | 'cancelled';
  fields: ConfirmField[];
  effects: string[];
  extra?: React.ReactNode;
  onChange: (key: string, value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  result?: { text: string; linkLabel: string };
  onOpen?: () => void;
  testID?: string;
}) {
  const t = useTheme();
  const pending = state === 'pending';
  const tag = pending ? '待確認' : state === 'confirmed' ? '已寫入' : '已取消';
  return (
    <View testID={testID} style={{ backgroundColor: t.c.surface, borderWidth: 1, borderColor: pending ? t.c.ledgerTint : t.c.border, borderRadius: t.radius.xl, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12, backgroundColor: pending ? t.c.ledgerTint : t.c.surface }}>
        <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{title}</Text>
        <Text testID={testID ? `${testID}-state` : undefined} style={[t.type.micro, { fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: t.radius.pill, overflow: 'hidden', backgroundColor: pending ? t.c.surface : t.c.surfaceSubtle, color: pending ? t.c.ledgerStrong : state === 'confirmed' ? t.c.inventory : t.c.muted }]}>{tag}</Text>
      </View>
      {pending ? (
        <>
          <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
            {fields.map((f) => (
              <View key={f.key} style={{ borderBottomWidth: 1, borderBottomColor: t.c.divider, paddingVertical: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 40 }}>
                  <Text style={[t.type.caption, { color: f.error ? t.c.danger : t.c.muted }]}>{f.label}</Text>
                  <TextInput
                    value={f.value}
                    onChangeText={(v) => onChange(f.key, v)}
                    keyboardType={f.keyboard ?? 'default'}
                    placeholder={f.placeholder}
                    placeholderTextColor={t.c.muted}
                    accessibilityLabel={f.label}
                    testID={testID ? `${testID}-${f.key}` : undefined}
                    style={[t.type.control, { width: 170, height: 36, borderWidth: 1, borderColor: f.error ? t.c.danger : t.c.fieldBorder, borderRadius: t.radius.sm, paddingHorizontal: 10, textAlign: 'right', color: t.c.ink, backgroundColor: t.c.surface }]}
                  />
                </View>
                {f.error ? <Text style={[t.type.caption, { color: t.c.danger }]} testID={testID ? `${testID}-error` : undefined}>{f.error}</Text> : null}
              </View>
            ))}
            {extra}
            {effects.length ? (
              <View style={{ paddingTop: 10 }}>
                <Text style={[t.type.caption, { color: t.c.ink2, fontWeight: '700' }]}>確認後會：</Text>
                {effects.map((e) => <Text key={e} style={[t.type.caption, { color: t.c.ink2 }]}>・{e}</Text>)}
              </View>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', gap: t.space[2], paddingHorizontal: 14, paddingBottom: 14 }}>
            <View style={{ flex: 1 }}><Button label="取消" variant="secondary" block onPress={onCancel} testID={testID ? `${testID}-cancel` : undefined} /></View>
            <View style={{ flex: 1 }}><Button label="確認寫入" block onPress={onConfirm} testID={testID ? `${testID}-confirm` : undefined} /></View>
          </View>
        </>
      ) : (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 4 }}>
          {state === 'confirmed' && result ? (
            <>
              <Text style={[t.type.control, { color: t.c.ink }]}>{result.text}</Text>
              {onOpen ? <Pressable accessibilityRole="link" onPress={onOpen} testID={testID ? `${testID}-open` : undefined}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={[t.type.control, { color: t.c.inventory, fontWeight: '700' }]}>{result.linkLabel}</Text><Icon name="forward" size={16} color={t.c.inventory} /></View></Pressable> : null}
            </>
          ) : <Text style={[t.type.caption, { color: t.c.muted }]}>已取消，沒有寫入任何資料</Text>}
        </View>
      )}
    </View>
  );
}
