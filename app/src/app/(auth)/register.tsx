import { registerSchema } from '@home/shared';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Button, FormField, Notice, Screen } from '../../components';
import { useSession } from '../../data/session';
import { useForm } from '../../data/useForm';
import { useTheme } from '../../theme';

export default function Register() {
  const t = useTheme();
  const { register } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const form = useForm(registerSchema);
  return (
    <Screen
      title="建立帳號"
      subtitle="稱呼會顯示給家人看，例如「媽媽」"
      footer={
        <>
          <Button label="建立帳號" block loading={form.busy} onPress={() => form.submit({ email, password, displayName }, register)} testID="register-submit" />
          <Link href="/login" style={[t.type.control, { color: t.accent, textAlign: 'center', paddingVertical: t.space[3] }]}>
            已經有帳號？登入
          </Link>
        </>
      }
    >
      {form.formError ? <Notice text={form.formError} /> : null}
      <FormField label="稱呼" value={displayName} onChangeText={setDisplayName} maxLength={20} error={form.errors.displayName} testID="register-name" />
      <FormField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={form.errors.email} testID="register-email" />
      <FormField label="密碼" value={password} onChangeText={setPassword} secureTextEntry hint="至少 8 碼" autoComplete="new-password" error={form.errors.password} testID="register-password" />
    </Screen>
  );
}
