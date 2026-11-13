import {
  ASSET_EVENT_LABEL, ASSET_STATUS_LABEL, DOCUMENT_LABEL, REQUIRED_DOCUMENTS, locationPath, todayTaipei, warrantyState,
  type AssetDetailDto, type AssetEventType, type DocumentDto, type DocumentType,
} from '@home/shared';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, ConfirmDialog, DateField, EmptyState, FormField, isIsoDate, Notice, Section, useToast } from '../../components';
import { formatDate } from '../../components/DateField';
import { PhotoSlot } from '../../features/ItemSheet';
import { api, ApiError } from '../../data/api';
import { pickPhoto, uploadDocument } from '../../data/files';
import { AssetEventRow, itemViews, locationNodes, mutations, ScheduleRow } from '../../data/inventory';
import { liveRows } from '../../data/sync';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';

const EVENT_CHOICES: AssetEventType[] = ['Maintenance', 'Repair', 'ConsumableReplace', 'Dispose', 'Sell'];

/** 設備詳情：高頻「完成保養並記錄」置頂；憑證缺漏提示；照片走私有簽章 URL */
export default function AssetDetail() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sync, mutate, offline } = useSession();
  const item = useMemo(() => itemViews(sync).find((i) => i.id === id), [sync, id]);
  const nodes = useMemo(() => locationNodes(sync), [sync]);
  const asset = item?.asset ?? null;
  const schedules = useMemo(() => (asset ? liveRows<ScheduleRow>(sync, 'schedule').filter((s) => s.assetId === asset.id).sort((a, b) => (a.nextDueAt < b.nextDueAt ? -1 : 1)) : []), [sync, asset]);
  const events = useMemo(() => (asset ? liveRows<AssetEventRow>(sync, 'assetEvent').filter((e) => e.assetId === asset.id).sort((a, b) => (a.eventDate === b.eventDate ? (a.createdAt < b.createdAt ? 1 : -1) : a.eventDate < b.eventDate ? 1 : -1)) : []), [sync, asset]);
  const [docs, setDocs] = useState<DocumentDto[]>([]);
  const [docError, setDocError] = useState<string>();
  const [uploading, setUploading] = useState<string | null>(null);
  const [eventSheet, setEventSheet] = useState<{ type: AssetEventType; scheduleId?: string } | null>(null);
  const [evDate, setEvDate] = useState(todayTaipei());
  const [evDesc, setEvDesc] = useState('');
  const [evCost, setEvCost] = useState('');
  const [schedSheet, setSchedSheet] = useState(false);
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDays, setSchedDays] = useState('90');
  const [infoSheet, setInfoSheet] = useState(false);
  const [warranty, setWarranty] = useState('');
  const [serial, setSerial] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadDocs = useCallback(async () => {
    if (!item) return;
    try {
      const d = await api<AssetDetailDto>('GET', `/items/${item.id}/asset`);
      setDocs(d.documents);
      setDocError(undefined);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setDocError('目前離線，連線後才能查看憑證照片');
    }
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadDocs();
  }, [loadDocs, sync.cursor]);

  if (!item || !asset) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4] }}>
        <BackHeader title="設備" />
        <EmptyState text="找不到這個設備，可能已被刪除。" actionLabel="回到物品清單" onAction={() => router.replace('/items')} />
      </SafeAreaView>
    );
  }

  const today = todayTaipei();
  const ws = warrantyState(asset.warrantyUntil, today);
  const daysLeft = asset.warrantyUntil ? Math.round((Date.parse(asset.warrantyUntil) - Date.parse(today)) / 86400000) : 0;
  const retired = asset.status === 'Disposed' || asset.status === 'Sold';

  const takePhoto = async (type: DocumentType) => {
    const p = await pickPhoto('camera');
    if (!p) return;
    setUploading(type);
    try {
      await uploadDocument(asset.id, type, p);
      toast.show({ message: `已上傳${DOCUMENT_LABEL[type]}` });
      await loadDocs();
    } catch (e) {
      setDocError(e instanceof ApiError ? e.message : '上傳失敗');
    } finally {
      setUploading(null);
    }
  };

  const removeDoc = async (d: DocumentDto) => {
    try {
      await api('DELETE', `/documents/${d.id}`);
      setDocs((x) => x.filter((y) => y.id !== d.id));
      toast.show({ message: `已刪除${DOCUMENT_LABEL[d.type as DocumentType] ?? '憑證'}`, onUndo: async () => { await api('POST', `/documents/${d.id}/restore`); await loadDocs(); } });
    } catch (e) {
      setDocError(e instanceof ApiError ? e.message : '刪除失敗');
    }
  };

  const openEvent = (type: AssetEventType, scheduleId?: string) => {
    setEventSheet({ type, scheduleId });
    setEvDate(today);
    setEvDesc(scheduleId ? schedules.find((s) => s.id === scheduleId)?.title ?? '' : '');
    setEvCost('');
  };

  const saveEvent = () => {
    if (!eventSheet || !isIsoDate(evDate)) return;
    const schedule = schedules.find((s) => s.id === eventSheet.scheduleId);
    mutate(mutations.assetEvent(asset.id, { type: eventSheet.type, eventDate: evDate, description: evDesc.trim(), cost: evCost ? Number(evCost) : null, scheduleId: schedule?.id }, schedule));
    toast.show({ message: schedule ? `已記錄${schedule.title}・下次 ${formatDate(nextDue(evDate, schedule.intervalDays))}` : `已記錄${ASSET_EVENT_LABEL[eventSheet.type]}` });
    setEventSheet(null);
  };

  const saveSchedule = async () => {
    const days = Number(schedDays);
    if (!schedTitle.trim() || !(days >= 1)) return;
    const list = [...schedules.map((s) => ({ id: s.id, type: s.type, title: s.title, intervalDays: s.intervalDays, lastDoneAt: s.lastDoneAt })), { id: Crypto.randomUUID(), type: 'Maintenance', title: schedTitle.trim(), intervalDays: days, lastDoneAt: today }];
    mutate({ id: Crypto.randomUUID(), method: 'PUT', path: `/assets/${asset.id}/schedules`, body: { schedules: list }, label: '保養排程' });
    toast.show({ message: `已新增排程「${schedTitle.trim()}」・每 ${days} 天` });
    setSchedSheet(false);
  };

  const byType = (type: string) => docs.find((d) => d.type === type);
  const missing = REQUIRED_DOCUMENTS.filter((d) => !byType(d));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], gap: t.space[4], paddingBottom: 40 }}>
        <BackHeader
          title={item.name}
          actions={[
            { icon: '✎', label: '編輯', onPress: () => { setWarranty(asset.warrantyUntil ?? ''); setSerial(asset.serialNumber ?? ''); setInfoSheet(true); } },
            { icon: '🗑', label: '刪除', danger: true, onPress: () => setConfirmDelete(true) },
          ]}
        />

        <View style={{ backgroundColor: t.c.infoTint, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[2] }}>
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
            <Badge label={ASSET_STATUS_LABEL[asset.status]} tone={retired ? 'neutral' : 'ok'} />
            {ws === 'expiring' ? <Badge label={`保固剩 ${daysLeft} 天`} tone="warning" /> : ws === 'expired' ? <Badge label="保固已過期" tone="danger" /> : ws === 'active' ? <Badge label="保固中" tone="info" /> : null}
            {missing.length ? <Badge label={`憑證缺 ${missing.length} 項`} tone="pending" /> : null}
          </View>
          <Text style={[t.type.body, { color: t.c.ink2 }]}>
            {locationPath(nodes, asset.locationId) || '未指定位置'}
            {asset.warrantyUntil ? `・保固到 ${formatDate(asset.warrantyUntil)}` : ''}
          </Text>
          {!retired && schedules[0] ? (
            <Button label={`完成${schedules[0].title}並記錄`} onPress={() => openEvent('Maintenance', schedules[0].id)} testID="maintenance-done" />
          ) : null}
          {!retired ? <Button label="新增紀錄" variant="outline" onPress={() => openEvent('Repair')} testID="event-add" /> : null}
        </View>

        <Section title={`保固憑證${missing.length ? `・缺 ${missing.length} 項` : '・齊全'}`} testID="documents">
          {docError ? <Notice tone="info" text={docError} /> : null}
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            {REQUIRED_DOCUMENTS.map((type) => {
              const d = byType(type);
              return (
                <View key={type} style={{ flex: 1, gap: 4 }}>
                  <PhotoSlot label={uploading === type ? '上傳中…' : DOCUMENT_LABEL[type]} uri={d?.thumbnailUrl} disabled={offline || !!uploading} onPick={() => (d ? undefined : takePhoto(type))} testID={`doc-${type}`} />
                  {d ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={`刪除${DOCUMENT_LABEL[type]}`} onPress={() => removeDoc(d)} hitSlop={6}>
                      <Text style={[t.type.micro, { color: t.c.danger, textAlign: 'center' }]}>刪除</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          <Text style={[t.type.caption, { color: t.c.muted }]}>照片只有家庭成員看得到；保固到期前 30 天會提醒並附上憑證。</Text>
        </Section>

        <Section title="保養排程" right={<Pressable accessibilityRole="button" onPress={() => { setSchedTitle(''); setSchedDays('90'); setSchedSheet(true); }} hitSlop={8} testID="schedule-add"><Text style={[t.type.control, { color: t.accent }]}>＋ 新增</Text></Pressable>}>
          {!schedules.length ? <EmptyState text="還沒有保養排程。例如冷氣每 90 天清洗濾網，到期前會提醒你。" /> : null}
          {schedules.map((s) => (
            <Card key={s.id} style={{ flexDirection: 'row', alignItems: 'center', padding: t.space[3] }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{s.title}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>每 {s.intervalDays} 天・下次 {formatDate(s.nextDueAt)}</Text>
              </View>
              {s.nextDueAt <= today ? <Badge label="該保養了" tone="info" /> : null}
            </Card>
          ))}
        </Section>

        <Section title="紀錄">
          {!events.length ? <EmptyState text="還沒有紀錄。保養、維修、更換耗材都會記在這裡。" /> : null}
          {events.map((e) => (
            <View key={e.id} style={{ flexDirection: 'row', gap: t.space[3], paddingVertical: t.space[2], borderBottomWidth: 1, borderBottomColor: t.c.divider }}>
              <Text style={[t.type.label, { color: t.c.muted, width: 84 }]}>{e.eventDate.replace(/-/g, '/')}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>{ASSET_EVENT_LABEL[e.type as AssetEventType]}{e.description ? `・${e.description}` : ''}</Text>
                {e.cost ? <Text style={[t.type.caption, { color: t.c.muted }]}>NT$ {e.cost.toLocaleString()}</Text> : null}
              </View>
            </View>
          ))}
        </Section>
      </ScrollView>

      <BottomSheet visible={!!eventSheet} onClose={() => setEventSheet(null)} title={eventSheet?.scheduleId ? '完成保養' : '新增紀錄'} footer={<Button label="記錄" block onPress={saveEvent} testID="event-save" />}>
        {!eventSheet?.scheduleId ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
            {EVENT_CHOICES.map((c) => <Chip key={c} role="radio" label={ASSET_EVENT_LABEL[c]} selected={eventSheet?.type === c} onPress={() => setEventSheet((s) => (s ? { ...s, type: c } : s))} />)}
          </View>
        ) : null}
        <DateField label="日期" value={evDate} onChange={setEvDate} quick={false} />
        <FormField label="說明" value={evDesc} onChangeText={setEvDesc} placeholder="例：清洗濾網" />
        <FormField label="費用（選填，新台幣）" value={evCost} onChangeText={(v) => setEvCost(v.replace(/\D/g, ''))} keyboardType="number-pad" />
        {eventSheet?.type === 'Dispose' || eventSheet?.type === 'Sell' ? <Text style={[t.type.caption, { color: t.c.muted }]}>設備會改為「{eventSheet.type === 'Dispose' ? '已丟棄' : '已轉賣'}」並保留所有紀錄。</Text> : null}
      </BottomSheet>

      <BottomSheet visible={schedSheet} onClose={() => setSchedSheet(false)} title="新增保養排程" footer={<Button label="新增排程" block onPress={saveSchedule} testID="schedule-save" />}>
        <FormField label="名稱" value={schedTitle} onChangeText={setSchedTitle} placeholder="例：清洗濾網" testID="schedule-title" />
        <FormField label="每幾天一次" value={schedDays} onChangeText={(v) => setSchedDays(v.replace(/\D/g, ''))} keyboardType="number-pad" testID="schedule-days" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>從今天起算，下次 {schedDays && Number(schedDays) > 0 ? formatDate(nextDue(today, Number(schedDays))) : '—'}</Text>
      </BottomSheet>

      <BottomSheet visible={infoSheet} onClose={() => setInfoSheet(false)} title="編輯設備資料" footer={<Button label="儲存" block onPress={() => {
        if (warranty && !isIsoDate(warranty)) return;
        mutate({ id: Crypto.randomUUID(), method: 'PATCH', path: `/assets/${asset.id}`, body: { warrantyUntil: warranty || null, serialNumber: serial.trim() || null }, label: '更新設備資料' });
        toast.show({ message: '已更新設備資料' });
        setInfoSheet(false);
      }} />}>
        <FormField label="序號" value={serial} onChangeText={setSerial} />
        <DateField label="保固到期" value={warranty} onChange={setWarranty} />
      </BottomSheet>

      <ConfirmDialog
        visible={confirmDelete}
        title={`刪除「${item.name}」？`}
        message="刪除會連同保養紀錄與憑證一起隱藏。如果設備壞了或送人，改用「丟棄」可以保留歷史紀錄。"
        confirmLabel="刪除"
        alternative={retired ? undefined : { label: '改為丟棄並保留紀錄', onPress: () => { mutate(mutations.assetEvent(asset.id, { type: 'Dispose', eventDate: today, description: '' })); toast.show({ message: `已將「${item.name}」標記為丟棄` }); setConfirmDelete(false); } }}
        onConfirm={() => {
          mutate(mutations.deleteItem(item));
          toast.show({ message: `已刪除「${item.name}」`, onUndo: async () => mutate(mutations.restoreItem(item)) });
          setConfirmDelete(false);
          router.replace('/items');
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </SafeAreaView>
  );
}

function nextDue(from: string, days: number) {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
