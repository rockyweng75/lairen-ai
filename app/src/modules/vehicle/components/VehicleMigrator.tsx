import { useEffect, useRef } from 'react';
import { mutations } from '../../../data/mutations';
import { useSession } from '../../../data/session';
import { vehiclesToMigrate } from '../data';

/**
 * 車輛舊資料移轉（#38）：舊的強制險到期、保養週期欄位轉成保單與保養項目。
 * 開 App 或同步收到舊版資料時自動執行一次；id 固定，多台裝置同時移轉也不會重複。
 */
export function VehicleMigrator() {
  const { status, sync, mutate, me } = useSession();
  const pending = useRef<string>('');
  useEffect(() => {
    if (status !== 'ready' || !me) return;
    const ids = vehiclesToMigrate(sync).map((v) => v.id).join(',');
    if (!ids || pending.current === ids) return;
    pending.current = ids;
    const m = mutations.migrateVehicles(sync);
    if (m) mutate(m);
  }, [status, sync, me, mutate]);
  return null;
}
