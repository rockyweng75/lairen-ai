import type { ContactAction, ContactActionKind } from '@home/shared';
import { Linking, Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icon';
import { useToast } from '../../components';
import { useTheme } from '../../theme';

/** 動作圖示（通訊軟體不用品牌標誌，圖示下方一定有文字） */
export const ACTION_ICON: Record<ContactActionKind, IconName> = { call: 'phone', sms: 'sms', line: 'chat', whatsapp: 'chat', telegram: 'send', messenger: 'chat', email: 'mail' };

/** 開系統連結：tel: 開撥號畫面（不直接撥出）、sms: 開簡訊 App；通訊軟體是 https 連結，沒安裝時開網頁版 */
export async function openAction(a: ContactAction): Promise<boolean> {
  try {
    await Linking.openURL(a.url);
    return true;
  } catch {
    return false;
  }
}

/** 點聯絡人展開的動作圖示列（只顯示有填的）；primary 強調助手指定的那一個 */
export function ContactActions({ actions, primary, testID }: { actions: ContactAction[]; primary?: ContactActionKind | null; testID?: string }) {
  const t = useTheme();
  const toast = useToast();
  if (!actions.length) return <Text style={[t.type.caption, { color: t.c.muted }]} testID={testID}>還沒有填聯絡方式</Text>;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} testID={testID}>
      {actions.map((a) => {
        const hi = a.kind === primary;
        return (
          <Pressable key={a.kind} accessibilityRole="link" accessibilityLabel={a.a11y} {...({ dataSet: { url: a.url } } as object)} testID={`contact-action-${a.kind}`}
            onPress={() => void openAction(a).then((ok) => { if (!ok) toast.show({ message: `沒辦法開啟${a.label}` }); })}
            style={{ alignItems: 'center', gap: 2, minWidth: 56, minHeight: t.size.touch, paddingVertical: t.space[1], paddingHorizontal: t.space[2], borderRadius: t.radius.lg, backgroundColor: hi ? t.accentTint : t.c.surfaceSubtle }}>
            <Icon name={ACTION_ICON[a.kind]} size={20} color={hi ? t.accent : t.c.ink2} />
            <Text style={[t.type.micro, { color: hi ? t.accent : t.c.ink2 }]}>{a.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
