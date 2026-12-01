import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../components';
import { RESTORE_NOTICE_KEY, type RestoreNotice as Notice } from '../data/householdBackup';
import { persist } from '../data/persist';
import { useSession } from '../data/session';

/** 還原後的提示訊息（純函式，測試用） */
export function restoreNoticeText(n: Pick<Notice, 'gaps' | 'restored'>): string {
  return [
    n.restored.length ? `已一併還原：${n.restored.join('、')}。` : '',
    `需要重新設定：\n${n.gaps.map((g) => `・${g}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}

/**
 * issue 112：從備份還原後顯示一次「需要重新設定」的項目（不管停在哪個畫面），按「知道了」後清除。
 */
export function RestoreNotice() {
  const { status } = useSession();
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (status !== 'ready') return;
    void persist.read<Notice>(RESTORE_NOTICE_KEY).then((n) => setNotice(n && Array.isArray(n.gaps) ? n : null)).catch(() => null);
  }, [status]);
  const close = () => { setNotice(null); void persist.write(RESTORE_NOTICE_KEY, null).catch(() => undefined); };
  return (
    <ConfirmDialog visible={!!notice} blocked title="已從備份還原" message={notice ? restoreNoticeText(notice) : ''} confirmLabel="知道了" onConfirm={close} onCancel={close} />
  );
}
