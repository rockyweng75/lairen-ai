import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { removalKeyShareHint } from '../data/keyShare';
import { BackHeader, ConfirmDialog, EmptyState, Notice, Screen, Section, SwipeGroup, SwipeHint, SwipeRow, useToast } from '../components';
import { formatDate } from '../components/DateField';
import { myDevices, type MyDevice } from '../data/devices';
import { useSession } from '../data/session';
import { useTheme } from '../theme';

const taipei = (iso: string) => new Date(Date.parse(iso) + 8 * 3600000).toISOString();
const when = (iso: string) => `${formatDate(taipei(iso).slice(0, 10))} ${taipei(iso).slice(11, 16)}`;

/**
 * 我的裝置（#45）：本人已配對的裝置，可移除另一台。
 * 移除時產生新版個人帳金鑰、只封裝給其餘的裝置；被移除的裝置之後解不開新的個人帳（既有資料無法收回）。
 * 有設定同步時可一併更換全家的家庭金鑰與同步權杖（#52，預設勾選）：被移除的裝置之後讀不到也寫不進共用資料。
 */
export default function MyDevices() {
  const t = useTheme();
  const toast = useToast();
  const { me, sync, deviceId, removeMyDevice, deviceRevoked, lastSeenByDevice, secret } = useSession();
  const [confirm, setConfirm] = useState<MyDevice | null>(null);
  const [rotateAll, setRotateAll] = useState(true);
  const canRotateAll = !!secret?.sync;
  const [notice, setNotice] = useState<string | null>(null);
  const list = useMemo(() => (me ? myDevices(sync, me.id, deviceId, lastSeenByDevice()) : []), [sync, me, deviceId, lastSeenByDevice]);
  const others = list.filter((d) => !d.current);

  const remove = async (d: MyDevice, rotateHousehold: boolean) => {
    setNotice(null);
    try {
      const r = await removeMyDevice(d.deviceId, { rotateHousehold });
      toast.show({ message: r.householdRotated ? `已移除「${d.name}」，並更換全家的同步金鑰` : `已移除「${d.name}」，並更換個人帳金鑰` });
      const lines: string[] = [];
      if (r.pending) lines.push('目前連不上同步管道：已在這台移除，連線後會自動完成換金鑰。');
      if (r.missing.length) {
        const names = new Map(list.map((x) => [x.deviceId, x.name]));
        lines.push(`需要重新配對：${r.missing.map((id) => names.get(id) ?? id.slice(0, 4)).join('、')} 還沒同步到目前的個人帳金鑰，拿不到新的個人帳金鑰；請在那台裝置用「加入我的另一台裝置」重新配對。`);
      }
      if (r.missingMembers.length) lines.push(`需要重新配對：${r.missingMembers.join('、')} 還沒有登記裝置，收不到新的同步金鑰，請重新加入。`);
      if (r.householdRotated && !r.pending) lines.push(`收到新同步金鑰的裝置：${r.recipients.length ? r.recipients.join('、') : '沒有其他裝置'}。看到不認識的裝置，請到「家庭與設定」移除。`);
      if (r.householdRotated && secret?.sync?.kind === 'gdrive') lines.push('使用 Google 雲端硬碟同步：若那台裝置登入的是別的 Google 帳號，請到雲端硬碟取消分享給它。');
      const hint = removalKeyShareHint(sync);
      if (hint) lines.push(hint);
      if (lines.length) setNotice(lines.join('\n'));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '移除失敗');
    }
  };

  return (
    <Screen>
      <BackHeader title="我的裝置" />
      {deviceRevoked ? (
        <Notice testID="device-revoked" text="這台裝置已被移除，已停止同步：之後的資料在這台看不到，這台的新紀錄也不會送出。本機資料保留；要清除，請到「家庭與設定」選「離開家庭」。" />
      ) : (
        <Text style={[t.type.caption, { color: t.c.muted }]}>用「加入我的另一台裝置」配對的手機、平板。移除後會更換個人帳金鑰，有設定同步時可一併更換全家的同步金鑰：被移除的裝置看不到之後的資料，但已經在那台裝置上的資料無法收回。</Text>
      )}
      {notice ? <Notice text={notice} testID="devices-notice" /> : null}
      <Section title={`已配對・${list.length} 台`} testID="devices-section">
        {!list.length ? <EmptyState icon="settings" text="還沒有登記裝置。" /> : null}
        {others.length && !deviceRevoked ? <SwipeHint text="向左滑可移除這台裝置" /> : null}
        <SwipeGroup>
          {list.map((d) => {
            const body = (
              <View style={{ gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{d.name}{d.current ? '（這台）' : ''}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>
                  {d.joinedAt ? `加入 ${formatDate(taipei(d.joinedAt).slice(0, 10))}` : '加入時間不明'}・{d.lastSyncAt ? `最後同步 ${when(d.lastSyncAt)}` : '還沒同步'}
                </Text>
              </View>
            );
            if (d.current || deviceRevoked) {
              return (
                <View key={d.deviceId} testID={`device-${d.current ? 'current' : d.deviceId.slice(0, 4).toUpperCase()}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>
                  {body}
                </View>
              );
            }
            return (
              <SwipeRow key={d.deviceId} id={d.deviceId} testID={`device-${d.deviceId.slice(0, 4).toUpperCase()}`} actions={[{ label: '移除這台裝置', icon: 'close', onPress: () => setConfirm(d) }]}>
                {body}
              </SwipeRow>
            );
          })}
        </SwipeGroup>
      </Section>
      <ConfirmDialog
        visible={!!confirm}
        title={`移除「${confirm?.name ?? ''}」？`}
        message={`會更換你的個人帳金鑰，新的金鑰只交給你其餘的裝置：被移除的裝置之後看不到新的個人帳。${canRotateAll && rotateAll ? '' : '共用的家庭資料它仍讀得到。'}已經在那台裝置上的資料無法收回。這個動作不能復原，需要的話請重新配對。`}
        confirmLabel="移除並更換金鑰"
        option={canRotateAll ? { label: '同時更換全家的同步金鑰（建議）', description: '全家其他裝置會自動收到新金鑰；被移除的裝置之後讀不到也寫不進共用資料。', value: rotateAll, onChange: setRotateAll, testID: 'rotate-household' } : undefined}
        onConfirm={() => { const d = confirm!; setConfirm(null); void remove(d, canRotateAll && rotateAll); }}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
