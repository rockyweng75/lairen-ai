import { useCallback, useRef } from 'react';
import { useToast, type ToastOptions } from '../../../components';
import type { ItemRow } from '../data';
import { mutations } from '../../../data/mutations';
import { addItemToShopping, quickMessage, quickStep, type QuickBurst, type QuickKind } from '../quick';
import { useSession } from '../../../data/session';

/**
 * 一步用掉／入庫與一步加採購（#62）：物品清單 −／＋、今天頁「用掉」、首頁待處理「加採購」共用。
 * 連按的合併狀態只放在記憶體（ref），寫入一律走 mutations；Toast 可復原。
 */
export function useQuickRecord(opts: { aboveNav?: boolean; /** 在 BottomSheet 裡時改用畫面內的提示（Modal 會蓋住 Toast） */ show?: (o: ToastOptions) => void } = {}) {
  const { sync, mutate } = useSession();
  const realToast = useToast();
  const toast = opts.show ? { show: opts.show } : realToast;
  const burst = useRef<QuickBurst | null>(null);
  // 連按很快時 sync 可能還沒更新：用 ref 拿最新的
  const syncRef = useRef(sync);
  syncRef.current = sync;

  const addShopping = useCallback((item: Pick<ItemRow, 'id' | 'name' | 'baseUnit'>) => {
    const m = addItemToShopping(syncRef.current, item);
    if (typeof m === 'string') return toast.show({ aboveNav: opts.aboveNav, message: m });
    mutate(m);
    toast.show({ aboveNav: opts.aboveNav, message: `已把「${item.name}」加入採購清單`, onUndo: async () => mutate(mutations.deleteShopping(m.id)) });
  }, [mutate, toast.show, opts.aboveNav]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = useCallback(async (item: ItemRow, kind: QuickKind) => {
    const r = quickStep(syncRef.current, item, kind, burst.current, Date.now());
    if (typeof r === 'string') {
      burst.current = null;
      return toast.show({ aboveNav: opts.aboveNav, message: r });
    }
    burst.current = r.burst;
    await mutate(r.mutation);
    const txId = r.mutation.txId;
    toast.show({
      aboveNav: opts.aboveNav,
      message: quickMessage(item, r),
      onUndo: async () => {
        burst.current = null;
        await mutate(mutations.undoTransaction(syncRef.current, txId));
      },
      action: r.offerShopping ? { label: '加進採購清單', onPress: () => addShopping(item), testID: 'toast-add-shopping' } : undefined,
    });
  }, [mutate, toast.show, addShopping, opts.aboveNav]); // eslint-disable-line react-hooks/exhaustive-deps

  return { step, addShopping };
}
