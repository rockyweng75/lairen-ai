import { StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { useTheme } from '../theme';

export interface FormFieldProps extends TextInputProps {
  label: string;
  error?: string;
  hint?: string;
}

/** 表單欄位：錯誤顯示在欄位下方（RFC 7807 errors 直接對應） */
export function FormField({ label, error, hint, style, ...rest }: FormFieldProps) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space[1] }}>
      <Text style={[t.type.label, { color: t.c.ink2 }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.c.muted}
        style={[
          styles.input,
          t.type.body,
          {
            color: t.c.ink, backgroundColor: t.c.surface, borderRadius: t.radius.md,
            borderColor: error ? t.c.danger : t.c.fieldBorder, minHeight: t.size.touch + 4, paddingHorizontal: t.space[3],
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <Text accessibilityRole="alert" style={[t.type.caption, { color: t.c.danger }]}>{error}</Text>
      ) : hint ? (
        <Text style={[t.type.caption, { color: t.c.muted }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ input: { borderWidth: 1 } });
