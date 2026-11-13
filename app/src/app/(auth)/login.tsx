import { loginSchema } from '@home/shared';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { Button, FormField, Notice, Screen } from '../../components';
import { useSession } from '../../data/session';
import { useForm } from '../../data/useForm';
import { useTheme } from '../../theme';

export default function Login() {
  const t = useTheme();
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const form = useForm(loginSchema);
  return (
    <Screen
      title="居家倉管"
      subtitle="登入後和家人一起管理家裡的東西"
      footer={
        <>
          <Button label="登入" block loading={form.busy} onPress={() => form.submit({ email, password }, login)} testID="login-submit" />
          <Link href="/register" style={[t.type.control, { color: t.accent, textAlign: 'center', paddingVertical: t.space[3] }]}>
            還沒有帳號？建立帳號
          </Link>
        </>
      }
    >
      {form.formError ? <Notice text={form.formError} /> : null}
      <FormField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={form.errors.email} testID="login-email" />
      <FormField label="密碼" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" error={form.errors.password} testID="login-password" />
      <Text style={[t.type.caption, { color: t.c.muted }]}>忘記密碼功能尚未開放。</Text>
    </Screen>
  );
}
