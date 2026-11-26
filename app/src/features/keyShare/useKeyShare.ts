import { useEffect, useState } from 'react';
import { loadKeyShare, onKeyShareChange, type KeyShareLocal } from '../../data/keyShare';
import { getRow } from '../../data/sync';
import { useSession } from '../../data/session';

/** #93 這台的金鑰分享狀態（收到的、等待補封的、要分享的服務）；變動時自動重讀 */
export function useKeyShare(): KeyShareLocal | null {
  const [v, setV] = useState<KeyShareLocal | null>(null);
  useEffect(() => {
    const load = () => void loadKeyShare().then((x) => setV({ ...x }), () => setV(null));
    load();
    return onKeyShareChange(load);
  }, []);
  return v;
}

/** 成員稱呼（找不到時「家人」） */
export function useMemberName() {
  const { sync } = useSession();
  return (id: string | null | undefined) => getRow<{ displayName: string }>(sync, 'member', id)?.displayName ?? '家人';
}
