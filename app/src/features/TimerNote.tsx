import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useTheme } from '../theme';

/** ＃108 小工具計時：畫面開著時倒數（不排通知） */
export function TimerNote({ endsAt }: { endsAt: string }) {
  const t = useTheme();
  const end = Date.parse(endsAt);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (now >= end) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [end, now >= end]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  return <Text style={[t.type.bodyStrong, { color: left ? t.c.ink : t.c.inventory }]} testID="ai-timer">{left ? `剩下 ${mm}:${ss}` : '時間到'}</Text>;
}
