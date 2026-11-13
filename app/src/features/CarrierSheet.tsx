import { isValidCarrier } from '@home/shared';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Barcode39, BottomSheet, Button, FormField, useToast } from '../components';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { getRow } from '../data/sync';
import { useTheme } from '../theme';

/** 手機條碼載具：結帳時出示給店員掃描 */
export function CarrierSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const { me, sync, mutate } = useSession();
  const carrier = me ? getRow<{ eInvoiceCarrier?: string | null }>(sync, 'member', me.id)?.eInvoiceCarrier ?? null : null;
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
    mutate(mutations.setCarrier(me.id, v));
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
          <FormField label="手機條碼" value={value} onChangeText={(v) => { setValue(v.toUpperCase()); setError(undefined); }} autoCapitalize="characters" maxLength={8} error={error} testID="carrier-input" />
        </>
      ) : carrier ? (
        <>
          <Barcode39 value={carrier} testID="carrier-barcode" />
          <Text style={[t.type.code, { color: t.c.ink, textAlign: 'center' }]}>{carrier}</Text>
          <Button label="修改條碼" variant="secondary" size="sm" onPress={() => setEditing(true)} style={{ alignSelf: 'center' }} />
        </>
      ) : null}
    </BottomSheet>
  );
}
