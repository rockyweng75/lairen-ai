import { useState } from 'react';
import type { ZodTypeAny, z } from 'zod';
import { zodToFieldErrors } from '@home/shared';
import { ApiError } from './api';

/** 送出時驗證；伺服器回傳的 RFC 7807 欄位錯誤顯示在欄位下方，其他錯誤顯示在表單上方 */
export function useForm<S extends ZodTypeAny>(schema: S) {
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(values: unknown, action: (data: z.output<S>) => Promise<void>) {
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
      if (e instanceof ApiError) {
        const fields = e.problem.errors ?? {};
        if (Object.keys(fields).length) setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v[0]])));
        else setFormError(e.problem.title);
      } else setFormError('發生錯誤，請稍後再試');
    } finally {
      setBusy(false);
    }
  }
  return { errors, formError, busy, submit };
}
