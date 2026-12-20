import { isValidCarrier } from '@home/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { GuideLink } from '../../../features/GuideSheet';
import { Barcode39, BottomSheet, Button, FormField, useToast } from '../../../components';
import { Icon } from '../../../components/Icon';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { getRow } from '../../../data/sync';
import { carrierLink } from '../../../data/widgets';
import { useTheme } from '../../../theme';

/** 手機條碼載具：結帳時出示給店員掃描 */
export function CarrierSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const router = useRouter();
  const { me, sync, mutate } = useSession();
  const row = me ? getRow<{ eInvoiceCarrier?: string | null; shareCarrier?: boolean }>(sync, 'member', me.id) : undefined;
  const carrier = row?.eInvoiceCarrier ?? null;
  const share = row?.shareCarrier === true;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (visible) {
      setEditing(!carrier);
      setValue(carrier ?? '/');
      setError(undefined);
    }
  }, [visible, carrier]);

  const save = () => {
    const v = value.trim().toUpperCase();
    if (!isValidCarrier(v)) return setError('格式為「/」加 7 碼英數字，例如 /AB12C3D');
    if (!me) return;
    const m = mutations.setCarrier(me.id, v);
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: '已儲存手機條碼' });
    setEditing(false);
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={editing ? '設定手機條碼載具' : `${me?.displayName ?? ''}的手機條碼`}
      testID="carrier-sheet"
      footer={editing ? <Button label="儲存" block onPress={save} testID="carrier-save" /> : <Button label="完成" block onPress={onClose} />}
    >
      {editing ? (
        <>
          <Text style={[t.type.body, { color: t.c.ink2 }]}>在財政部電子發票 App 可以找到你的手機條碼。</Text>
          <GuideLink id="carrier" label="還沒有手機條碼？" />
          <FormField label="手機條碼" value={value} onChangeText={(v) => { setValue(v.toUpperCase()); setError(undefined); }} autoCapitalize="characters" maxLength={8} error={error} testID="carrier-input" />
        </>
      ) : carrier ? (
        <>
          <Barcode39 value={carrier} testID="carrier-barcode" />
          <Text style={[t.type.code, { color: t.c.ink, textAlign: 'center' }]}>{carrier}</Text>
          <View style={{ flexDirection: 'row', gap: t.space[2], justifyContent: 'center' }}>
            <Button label="全螢幕顯示" size="sm" onPress={() => { onClose(); router.push(carrierLink(me?.id)); }} testID="carrier-fullscreen" />
            <Button label="修改條碼" variant="secondary" size="sm" onPress={() => setEditing(true)} />
          </View>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: share }} testID="carrier-share"
            onPress={() => {
              if (!me) return;
              mutate(mutations.setCarrierShare(me.id, !share));
              toast.show({ message: share ? '已設為不讓家人出示你的載具' : '已讓家人可以出示你的載具' });
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
            <Icon name={share ? 'checked' : 'unchecked'} size={20} color={share ? t.accent : t.c.muted} />
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>讓家人在賣場模式出示我的載具</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>桌面小工具與全螢幕條碼頁可以切換成員</Text>
            </View>
          </Pressable>
        </>
      ) : null}
    </BottomSheet>
  );
}
