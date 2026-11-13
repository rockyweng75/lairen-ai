/** 位置樹規則（data-model §2 Location） */
export const MAX_LOCATION_DEPTH = 4;

export interface LocationNode {
  id: string;
  name: string;
  parentId: string | null;
}

/** 第幾層（第一層 = 1）；資料有循環時回傳 Infinity */
export function depthOf(nodes: LocationNode[], id: string): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let d = 0;
  let cur = byId.get(id);
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur.id)) return Infinity;
    seen.add(cur.id);
    d += 1;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return d;
}

export function descendantIds(nodes: LocationNode[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const p = stack.pop()!;
    for (const n of nodes) {
      if (n.parentId === p && !out.has(n.id)) {
        out.add(n.id);
        stack.push(n.id);
      }
    }
  }
  return out;
}

/** 子樹高度（只有自己 = 1） */
export function subtreeHeight(nodes: LocationNode[], id: string): number {
  const kids = nodes.filter((n) => n.parentId === id);
  return 1 + (kids.length ? Math.max(...kids.map((k) => subtreeHeight(nodes, k.id))) : 0);
}

const norm = (s: string) => s.trim().toLowerCase();

/** 新增或改名、搬移前檢查；回傳錯誤訊息或 null */
export function checkLocationPlacement(
  nodes: LocationNode[],
  input: { id?: string; name: string; parentId: string | null },
): string | null {
  const name = input.name.trim();
  if (!name) return '請輸入位置名稱';
  if (input.parentId) {
    if (!nodes.some((n) => n.id === input.parentId)) return '找不到上層位置';
    if (input.id && (input.parentId === input.id || descendantIds(nodes, input.id).has(input.parentId))) {
      return '不能搬到自己或底下的位置';
    }
  }
  const parentDepth = input.parentId ? depthOf(nodes, input.parentId) : 0;
  const height = input.id && nodes.some((n) => n.id === input.id) ? subtreeHeight(nodes, input.id) : 1;
  if (parentDepth + height > MAX_LOCATION_DEPTH) return `位置最多 ${MAX_LOCATION_DEPTH} 層`;
  const dup = nodes.some((n) => n.id !== input.id && (n.parentId ?? null) === (input.parentId ?? null) && norm(n.name) === norm(name));
  if (dup) return '同一層已經有這個名稱';
  return null;
}

/** 搬移時可選的目標：排除自己與子孫，且搬過去不超過 4 層 */
export function moveTargets(nodes: LocationNode[], id: string): LocationNode[] {
  const banned = descendantIds(nodes, id);
  banned.add(id);
  const h = subtreeHeight(nodes, id);
  return nodes.filter((n) => !banned.has(n.id) && depthOf(nodes, n.id) + h <= MAX_LOCATION_DEPTH);
}

/** 「客廳 › 電視櫃 › 左抽屜」 */
export function locationPath(nodes: LocationNode[], id: string | null | undefined): string {
  if (!id) return '';
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parts: string[] = [];
  let cur = byId.get(id);
  let guard = 0;
  while (cur && guard++ < 10) {
    parts.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return parts.join(' › ');
}
