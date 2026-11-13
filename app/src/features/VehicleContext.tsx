import { createContext, useContext, useState, type ReactNode } from 'react';
import { vehicles } from '../data/vehicle';
import { useSession } from '../data/session';

const Ctx = createContext<{ id: string | null; setId: (id: string | null) => void }>({ id: null, setId: () => {} });

/** 總覽與統計共用目前選擇的車輛 */
export function VehicleSelection({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  return <Ctx.Provider value={{ id, setId }}>{children}</Ctx.Provider>;
}

export function useSelectedVehicle() {
  const { sync } = useSession();
  const { id, setId } = useContext(Ctx);
  const list = vehicles(sync);
  const current = list.find((v) => v.id === id) ?? list[0] ?? null;
  return { list, current, select: setId };
}
