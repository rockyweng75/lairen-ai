import { checkUrlPolicy } from '@home/shared';

/** issue 105 外出用的外網位址：空的回 undefined；網址政策不符（http:// 只限家裡網路）就丟出原因 */
export function relayAltOf(alt: string | undefined | null): string | undefined {
  const a = (alt ?? '').trim().replace(/\/+$/, '');
  if (!a || a === 'https:' || a === 'https:/' || a === 'https://') return undefined;
  const policy = checkUrlPolicy(a, 'sync');
  if (!policy.ok) throw new Error(`外出用網址：${policy.reason}`);
  return a;
}
