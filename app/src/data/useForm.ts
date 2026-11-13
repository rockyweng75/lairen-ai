import { useState } from 'react';
import type { ZodTypeAny, z } from 'zod';
import { zodToFieldErrors } from '@home/shared';

/** 送出時驗證；錯誤顯示在欄位下方 */
export function useForm<S extends ZodTypeAny>(schema: S) {
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(values: unknown, action: (data: z.output<S>) => Promise<void> | void) {
    setFormError(null);
    const r = schema.safeParse(values);
    if (!r.success) {
      setErrors(Object.fromEntries(Object.entries(zodToFieldErrors(r.error)).map(([k, v]) => [k, v[0]])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await action(r.data);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : '發生錯誤，請稍後再試');
    } finally {
      setBusy(false);
    }
  }
  return { errors, formError, busy, submit };
}
