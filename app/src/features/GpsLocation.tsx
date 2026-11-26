import { gpsStatusText, type GpsState } from '@home/shared';
import { useState } from 'react';
import { Linking, Platform, Switch, Text, View } from 'react-native';
import { Button, Card, Notice, useToast } from '../components';
import { declineGps, enableGps, turnOffGps } from '../data/gps';
import { emitLifeChange } from '../data/life';
import { runLifeRefresh, whenLifeReady } from '../data/lifeRefresh';
import { useTheme } from '../theme';

/**
 * 天氣「目前位置」（#92）：首次開啟生活資訊時的詢問卡、設定頁開關、失敗標示。
 * 只在前景、概略位置；在手機上換算成最近的鄉鎮區，只把鄉鎮區中心點送給天氣服務。
 */
export const GPS_PURPOSE = '只在 App 開著時取得概略位置，在手機上換算成最近的鄉鎮區，天氣服務只收到鄉鎮區的中心點；位置不會上傳，也不會同步給家人。';

async function afterEnable() {
  emitLifeChange();
  await whenLifeReady();
  await runLifeRefresh('auto').catch(() => null);
}

const openSettings = () => { if (Platform.OS !== 'web') void Linking.openSettings().catch(() => 0); };

/** 首次開啟生活資訊：詢問是否使用目前位置（拒絕就維持手動選的鄉鎮區） */
export function GpsAskCard({ gps }: { gps: GpsState }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  if (gps.asked && !denied) return null;
  if (denied) {
    return (
      <Notice tone="info" testID="life-gps-denied" text={`沒有位置權限，天氣維持手動選的地點。${Platform.OS === 'web' ? '可以在瀏覽器的網站設定允許位置。' : '想使用時可以到手機設定開啟「位置」權限（選「大概位置」即可）。'}`} />
    );
  }
  const allow = async () => {
    setBusy(true);
    try {
      const r = await enableGps();
      if (r.ok) await afterEnable();
      else { setDenied(true); emitLifeChange(); }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card testID="life-gps-ask" style={{ gap: t.space[2] }}>
      <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>用目前位置看天氣？</Text>
      <Text style={[t.type.caption, { color: t.c.ink2 }]}>{GPS_PURPOSE}</Text>
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <View style={{ flex: 1 }}><Button label="手動選地點" variant="secondary" size="sm" block onPress={() => void declineGps().then(emitLifeChange)} testID="life-gps-decline" /></View>
        <View style={{ flex: 1 }}><Button label="使用目前位置" icon="place" size="sm" block loading={busy} onPress={() => void allow()} testID="life-gps-allow" /></View>
      </View>
    </Card>
  );
}

/** 定位失敗或逾時：沿用上次位置並標示 */
export function GpsStatus({ gps }: { gps: GpsState }) {
  const t = useTheme();
  const text = gpsStatusText(gps);
  if (!text) return null;
  return <Text style={[t.type.caption, { color: t.c.warning }]} testID="life-gps-status">{text}</Text>;
}

/** 設定頁：「目前位置」開關（關閉時刪除已存座標） */
export function GpsSettingRow({ gps, manualDistricts }: { gps: GpsState; manualDistricts: string[] }) {
  const t = useTheme();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        const r = await enableGps();
        if (r.ok) { toast.show({ message: '已使用目前位置' }); await afterEnable(); } else { toast.show({ message: '沒有位置權限，維持手動選的地點' }); emitLifeChange(); }
      } else {
        await turnOffGps(manualDistricts);
        emitLifeChange();
        toast.show({ message: '已關閉目前位置，並刪除這台裝置上的位置' });
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: t.space[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
        <View style={{ flex: 1 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>目前位置</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]} testID="life-gps-district">{gps.enabled ? (gps.district ? `${gps.district}（今天頁顯示）` : '還沒有定位成功') : '關閉時只用下面手動選的地點'}</Text>
        </View>
        <Switch value={gps.enabled} disabled={busy} onValueChange={(v) => void toggle(v)} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="使用目前位置看天氣" testID="life-gps-toggle" />
      </View>
      <GpsStatus gps={gps} />
      {gps.enabled && gps.failure === 'denied' && Platform.OS !== 'web' ? <Button label="開啟手機設定" variant="outline" size="sm" onPress={openSettings} testID="life-gps-open-settings" /> : null}
    </View>
  );
}
