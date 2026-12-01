import { Modal, Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';

export interface ConfirmDialogProps {
  visible: boolean;
  /** 問句並帶物件名稱：「刪除「吸塵器」？」 */
  title: string;
  /** 說明後果與替代方案 */
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** 較安全的替代動作（例：改為丟棄並保留紀錄） */
  alternative?: { label: string; onPress: () => void };
  /** 做不到時只留「知道了」 */
  blocked?: boolean;
  /** 一併執行的選項（勾選框），例：「同時更換全家的同步金鑰（建議）」 */
  option?: { label: string; description?: string; value: boolean; onChange: (v: boolean) => void; testID?: string };
}

export function ConfirmDialog({ visible, title, message, confirmLabel, onConfirm, onCancel, alternative, blocked, option }: ConfirmDialogProps) {
  const t = useTheme();
  if (!visible) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: t.space[6] }}>
        <Pressable accessibilityLabel="取消" testID="dialog-scrim" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: t.c.scrim }} onPress={onCancel} />
        <View accessibilityRole="alert" accessibilityViewIsModal style={{ backgroundColor: t.c.surface, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[3] }}>
          <Text style={[t.type.sheetTitle, { color: t.c.ink }]}>{title}</Text>
          <Text style={[t.type.body, { color: t.c.ink2 }]}>{message}</Text>
          {option && !blocked ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: option.value }} aria-checked={option.value} accessibilityLabel={option.label} testID={option.testID} onPress={() => option.onChange(!option.value)} style={{ flexDirection: 'row', gap: t.space[3], alignItems: 'flex-start', paddingVertical: t.space[2] }}>
              <View style={{ width: 22, height: 22, marginTop: 1, borderRadius: t.radius.sm, borderWidth: 2, borderColor: option.value ? t.accent : t.c.fieldBorder, backgroundColor: option.value ? t.accent : t.c.surface, alignItems: 'center', justifyContent: 'center' }}>
                {option.value ? <Icon name="check" size={14} color={t.c.onAccent} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{option.label}</Text>
                {option.description ? <Text style={[t.type.caption, { color: t.c.muted }]}>{option.description}</Text> : null}
              </View>
            </Pressable>
          ) : null}
          <View style={{ gap: t.space[2], marginTop: t.space[2] }}>
            {blocked ? (
              <Button label="知道了" variant="secondary" size="md" block onPress={onCancel} testID="dialog-ok" />
            ) : (
              <>
                {alternative ? <Button label={alternative.label} variant="outline" size="md" block onPress={alternative.onPress} testID="dialog-alternative" /> : null}
                <Button label={confirmLabel} variant="danger" size="md" block onPress={onConfirm} testID="dialog-confirm" />
                <Button label="取消" variant="secondary" size="md" block onPress={onCancel} testID="dialog-cancel" />
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
