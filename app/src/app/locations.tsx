import { Redirect } from 'expo-router';

/** #63：「位置」分頁移到物品頁的「依位置」檢視；舊連結（開始使用清單、捷徑）導到這裡 */
export default function Locations() {
  return <Redirect href="/items?view=locations" />;
}
