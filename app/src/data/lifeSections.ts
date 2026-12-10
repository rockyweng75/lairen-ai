import { lifeSections, type LifeCategoryState } from '@home/shared';
import { useEffect, useState } from 'react';

/**
 * #64 生活資訊頁首分類列：今天＋開啟且有頁面的分類＋設定。
 * 分類狀態由 useLife 讀到設定與金鑰後更新（只存在這台裝置）；還沒讀到時用模組預設的子頁。
 */
let current: LifeCategoryState[] | null = null;
const listeners = new Set<() => void>();

export function setLifeCategories(cats: LifeCategoryState[]) {
  const same = current && current.length === cats.length && current.every((c, i) => c.id === cats[i].id && c.on === cats[i].on && c.locked === cats[i].locked);
  if (same) return;
  current = cats;
  for (const l of listeners) l();
}
export const lifeCategoriesNow = () => current;

export function useLifeSections(): Array<{ key: string; label: string; href: string }> | null {
  const [cats, setCats] = useState(current);
  useEffect(() => {
    const l = () => setCats(current);
    listeners.add(l);
    l();
    return () => { listeners.delete(l); };
  }, []);
  return cats ? lifeSections(cats) : null;
}
