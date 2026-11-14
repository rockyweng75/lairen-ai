import { Redirect } from 'expo-router';

/** 找不到的網址（例如網頁版從其他路徑開啟）一律回到起始頁，由起始頁決定要去哪 */
export default function NotFound() {
  return <Redirect href="/" />;
}
