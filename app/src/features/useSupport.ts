import { useEffect, useState } from 'react';
import { loadSupportPublic, type SupportPublicResult } from '../data/support';

/** 打開支持開發、未來計畫、許願板時讀公開 JSON（最多一天一次；離線用上次結果） */
export function useSupportPublic(): SupportPublicResult & { loading: boolean } {
  const [state, setState] = useState<SupportPublicResult & { loading: boolean }>({ data: null, configured: false, failed: false, loading: true });
  useEffect(() => {
    let alive = true;
    void loadSupportPublic().then((r) => { if (alive) setState({ ...r, loading: false }); }).catch(() => { if (alive) setState((s) => ({ ...s, loading: false })); });
    return () => { alive = false; };
  }, []);
  return state;
}

/** 「x 月 x 日更新」；沒資料時回傳 null */
export const updatedLabel = (iso: string | undefined | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `${d.getMonth() + 1} 月 ${d.getDate()} 日更新`;
};
