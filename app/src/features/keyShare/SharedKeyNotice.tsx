import type { KeyShareService } from '@home/shared';
import { Notice } from '../../components';
import { useKeyShare, useMemberName } from './useKeyShare';

/**
 * #93 金鑰設定頁的提示：正在使用家人分享的金鑰（家人看不到金鑰內容，只顯示誰分享的），
 * 或家人有分享但還在等對方的裝置補封。自己填了金鑰就用自己的。
 */
export function SharedKeyNotice({ service, usedBy }: { service: KeyShareService; usedBy?: string }) {
  const ks = useKeyShare();
  const name = useMemberName();
  if (usedBy) return <Notice tone="info" text={`正在使用 ${name(usedBy)} 分享的金鑰。你自己填了金鑰之後就改用你的。`} testID={`keyshare-using-${service}`} />;
  const waiting = ks && !ks.optOut ? ks.waiting.find((w) => w.service === service) : undefined;
  if (waiting) return <Notice tone="info" text={`等待 ${name(waiting.owner)} 的裝置分享（對方的裝置連上同步後就會送來）`} testID={`keyshare-waiting-${service}`} />;
  return null;
}
