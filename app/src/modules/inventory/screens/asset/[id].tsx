import { LinkedContacts } from '../../../../features/contacts/LinkedContacts';
import {
  addDays, ASSET_EVENT_LABEL, usesSinceMaintenance, ASSET_STATUS_LABEL, DOCUMENT_LABEL, REQUIRED_DOCUMENTS, locationPath, todayTaipei, warrantyState,
  type AssetEventType, type DocumentType, type SourceRef,
} from '@home/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useLairen } from '../../../../features/Lairen';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, ConfirmDialog, DateField, EmptyState, FormField, isIsoDate, Notice, Section, SwipeGroup, SwipeRow, useToast } from '../../../../components';
import { formatDate } from '../../../../components/DateField';
import { PhotoLibraryLink, PhotoSlot } from '../../components/ItemSheet';
import { pickPhoto } from '../../../../data/pickPhoto';
import { loadPhoto, savePhoto } from '../../../../data/photos';
import { isModuleOn } from '../../../../data/modules';
import { AssetEventRow, DocumentRow, itemViews, locationNodes, ScheduleRow } from '../../data';
import { mutations } from '../../../../data/mutations';
import { liveRows } from '../../../../data/sync';
import { useSession } from '../../../../data/session';
import { useTheme } from '../../../../theme';
import { CircleShareSection } from '../../components/circles/CircleShareSection';
import { LentBanner } from '../../components/circles/LentBanner';
import { Icon } from '../../../../components/Icon';
import { ItemIcon } from '../../../../components/ItemIcon';
import { useToday } from '../../../../data/today';

const EVENT_CHOICES: AssetEventType[] = ['Maintenance', 'Repair', 'ConsumableReplace', 'Dispose', 'Sell'];

/** 設備詳情：高頻「完成保養並記錄」置頂；憑證缺漏提示；照片存在本機 */
export default function AssetDetail() {
  // ＃107：設備頁的「問來人」開面板
  const lairen = useLairen();
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sync, mutate, secret } = useSession();
  const item = useMemo(() => itemViews(sync).find((i) => i.id === id), [sync, id]);
  const nodes = useMemo(() => locationNodes(sync), [sync]);
  const asset = item?.asset ?? null;
  const schedules = useMemo(() => (asset ? liveRows<ScheduleRow>(sync, 'schedule').filter((s) => s.assetId === asset.id).sort((a, b) => (a.nextDueAt < b.nextDueAt ? -1 : 1)) : []), [sync, asset]);
  const events = useMemo(() => (asset ? liveRows<AssetEventRow>(sync, 'assetEvent').filter((e) => e.assetId === asset.id).sort((a, b) => (a.eventDate === b.eventDate ? (a.createdAt < b.createdAt ? 1 : -1) : a.eventDate < b.eventDate ? 1 : -1)) : []), [sync, asset]);
  const docs = useMemo(() => (asset ? liveRows<DocumentRow>(sync, 'document').filter((d) => d.assetId === asset.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)) : []), [sync, asset]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [docError, setDocError] = useState<string>();
  const [saving, setSaving] = useState<string | null>(null);
  const [eventSheet, setEventSheet] = useState<{ type: AssetEventType; scheduleId?: string } | null>(null);
  const [evDate, setEvDate] = useState(todayTaipei());
  const [evDesc, setEvDesc] = useState('');
  const [evCost, setEvCost] = useState('');
  const [evReplace, setEvReplace] = useState<string | null>(null);
  const others = useMemo(() => itemViews(sync).filter((i) => i.trackingType === 'Asset' && i.id !== id && i.asset?.status !== 'Disposed' && i.asset?.status !== 'Sold'), [sync, id]);
  const [schedSheet, setSchedSheet] = useState(false);
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDays, setSchedDays] = useState('90');
  const [infoSheet, setInfoSheet] = useState(false);
  const [warranty, setWarranty] = useState('');
  const [serial, setSerial] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const entries = await Promise.all(docs.map(async (d) => [d.photo, await loadPhoto(d.photo)] as const));
      if (alive) setPhotoUrls(Object.fromEntries(entries.filter(([, v]) => v)) as Record<string, string>);
    })();
    return () => {
      alive = false;
    };
  }, [docs]);

  if (!item || !asset) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.c.bg, padding: t.space[4], paddingTop: t.space[6] }}>
        <BackHeader title="設備" />
        <EmptyState text="找不到這個設備，可能已被刪除。" actionLabel="回到物品清單" actionIcon="back" onAction={() => router.replace('/items')} />
      </SafeAreaView>
    );
  }

  const today = useToday();
  const ws = warrantyState(asset.warrantyUntil, today);
  const daysLeft = asset.warrantyUntil ? Math.round((Date.parse(asset.warrantyUntil) - Date.parse(today)) / 86400000) : 0;
  const retired = asset.status === 'Disposed' || asset.status === 'Sold';

  const takePhoto = async (type: DocumentType, source: 'camera' | 'library' = 'camera') => {
    const p = await pickPhoto(source);
    if (!p) return;
    setSaving(type);
    try {
      const ph = await savePhoto(p.uri);
      mutate(mutations.addDocument(asset.id, { type, photo: ph.hash, mimeType: ph.mimeType }));
      toast.show({ message: `已存入${DOCUMENT_LABEL[type]}` });
    } catch {
      setDocError('照片儲存失敗，請再試一次');
    } finally {
      setSaving(null);
    }
  };

  const removeDoc = (d: DocumentRow) => {
    mutate(mutations.deleteDocument(d.id));
    toast.show({ message: `已刪除${DOCUMENT_LABEL[d.type as DocumentType] ?? '憑證'}`, onUndo: async () => mutate(mutations.restoreDocument(d.id)) });
  };

  const openEvent = (type: AssetEventType, scheduleId?: string) => {
    setEventSheet({ type, scheduleId });
    setEvDate(today);
    setEvDesc(scheduleId ? schedules.find((s) => s.id === scheduleId)?.title ?? '' : '');
    setEvCost('');
    setEvReplace(null);
  };

  const saveEvent = () => {
    if (!eventSheet || !isIsoDate(evDate)) return;
    const schedule = schedules.find((s) => s.id === eventSheet.scheduleId);
    const m = mutations.assetEvent(sync, asset, { type: eventSheet.type, eventDate: evDate, description: evDesc.trim(), cost: evCost ? Number(evCost) : null, scheduleId: schedule?.id, replacedByItemId: evReplace });
    if (typeof m === 'string') return;
    mutate(m);
    toast.show({ message: schedule ? `已記錄${schedule.title}・下次 ${formatDate(nextDue(evDate, schedule.intervalDays))}` : evReplace ? `已將「${item.name}」替換成「${others.find((o) => o.id === evReplace)?.name ?? ''}」` : `已記錄${ASSET_EVENT_LABEL[eventSheet.type]}`, onUndo: async () => mutate(m.undo) });
    setEventSheet(null);
  };

  // 模組關聯（#37）：保養、保固轉成家庭計劃的待辦，記下來源可點回來
  const plansOn = isModuleOn(sync, 'plans');
  const toTodo = (title: string, date: string, source: SourceRef) => {
    const m = mutations.linkTodo(sync, { title, date, source, assignee: null, remind: 'Day1' });
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    const id = m.ids!.id;
    toast.show({ message: `已轉成待辦「${title}」・${formatDate(date)}`, onUndo: async () => mutate(mutations.deletePlan(id)) });
  };

  const saveSchedule = () => {
    const days = Number(schedDays);
    if (!schedTitle.trim() || !(days >= 1)) return;
    mutate(mutations.addSchedule(asset.id, { title: schedTitle.trim(), intervalDays: days, startFrom: today }));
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
            { icon: 'assistant', label: '問來人', onPress: () => lairen.open() },
            { icon: 'edit', label: '編輯', onPress: () => { setWarranty(asset.warrantyUntil ?? ''); setSerial(asset.serialNumber ?? ''); setInfoSheet(true); } },
            { icon: 'delete', label: '刪除', danger: true, onPress: () => setConfirmDelete(true) },
          ]}
        />
        <LentBanner itemId={item.id} />

        <View style={{ backgroundColor: t.c.infoTint, borderRadius: t.radius['2xl'], padding: t.space[5], gap: t.space[2] }}>
          <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap', alignItems: 'center' }}>
            <ItemIcon item={item} size={40} />
            <Badge label={ASSET_STATUS_LABEL[asset.status]} tone={retired ? 'neutral' : asset.status === 'Repairing' ? 'warning' : 'ok'} />
            {ws === 'expiring' ? <Badge label={`保固剩 ${daysLeft} 天`} tone="warning" /> : ws === 'expired' ? <Badge label="保固已過期" tone="danger" /> : ws === 'active' ? <Badge label="保固中" tone="info" /> : null}
            {missing.length ? <Badge label={`憑證缺 ${missing.length} 項`} tone="pending" /> : null}
          </View>
          <Text style={[t.type.body, { color: t.c.ink2 }]}>
            {locationPath(nodes, asset.locationId) || '未指定位置'}
            {asset.warrantyUntil ? `・保固到 ${formatDate(asset.warrantyUntil)}` : ''}
          </Text>
          {plansOn && asset.warrantyUntil && (ws === 'expiring' || ws === 'active') ? (
            <Pressable accessibilityRole="button" hitSlop={8} testID="warranty-todo" style={{ alignSelf: 'flex-start', minHeight: t.size.touch, justifyContent: 'center' }}
              onPress={() => toTodo(`${item.name}保固到期前確認`, addDays(asset.warrantyUntil!, -14) < today ? today : addDays(asset.warrantyUntil!, -14), { module: 'inventory', kind: 'warranty', id: asset.id, label: `${item.name}・保固` })}>
              <Text style={[t.type.control, { color: t.accent }]}>保固到期轉成待辦</Text>
            </Pressable>
          ) : null}
          {!retired && schedules[0] ? (
            <Button label={`完成${schedules[0].title}並記錄`} onPress={() => openEvent('Maintenance', schedules[0].id)} testID="maintenance-done" />
          ) : null}
          {!retired ? <Button label="新增紀錄" variant="outline" onPress={() => openEvent('Repair')} testID="event-add" /> : null}
          {!retired ? (
            <Pressable accessibilityRole="button" hitSlop={8} testID="asset-repairing" style={{ alignSelf: 'flex-start', minHeight: t.size.touch, justifyContent: 'center' }} onPress={() => {
              const on = asset.status !== 'Repairing';
              const m = mutations.setRepairing(asset, on);
              if (typeof m === 'string') return toast.show({ message: m });
              mutate(m);
              toast.show({ message: on ? `已標記「${item.name}」維修中，修好後記一筆維修就會改回使用中` : `已將「${item.name}」改回使用中`, onUndo: async () => mutate(m.undo) });
            }}>
              <Text style={[t.type.control, { color: t.accent }]}>{asset.status === 'Repairing' ? '改回使用中' : '標記維修中'}</Text>
            </Pressable>
          ) : null}
          {retired ? (
            <Button label="恢復使用" variant="outline" icon="undo" testID="asset-reinstate" onPress={() => {
              const m = mutations.reinstateAsset(sync, asset);
              if (typeof m === 'string') return toast.show({ message: m });
              mutate(m);
              toast.show({ message: `「${item.name}」已恢復使用`, onUndo: async () => mutate(m.undo) });
            }} />
          ) : null}
        </View>

        <Section title={`保固憑證${missing.length ? `・缺 ${missing.length} 項` : '・齊全'}`} testID="documents">
          {docError ? <Notice text={docError} /> : null}
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            {REQUIRED_DOCUMENTS.map((type) => {
              const d = byType(type);
              return (
                <View key={type} style={{ flex: 1, gap: 4 }}>
                  <PhotoSlot label={saving === type ? '儲存中…' : DOCUMENT_LABEL[type]} uri={d ? photoUrls[d.photo] : undefined} disabled={!!saving} onPick={() => (d ? undefined : takePhoto(type))} testID={`doc-${type}`} />
                  {d ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={`刪除${DOCUMENT_LABEL[type]}`} onPress={() => removeDoc(d)} hitSlop={6}>
                      <Text style={[t.type.micro, { color: t.c.danger, textAlign: 'center' }]}>刪除</Text>
                    </Pressable>
                  ) : (
                    <PhotoLibraryLink label={DOCUMENT_LABEL[type]} disabled={!!saving} onPress={() => void takePhoto(type, 'library')} testID={`doc-${type}-library`} />
                  )}
                </View>
              );
            })}
          </View>
          <Text style={[t.type.caption, { color: t.c.muted }]}>{secret?.sync ? '照片會加密後同步給家人，保管的地方看不到內容。' : '照片存在這台裝置；設定同步後會加密分享給家人。'}</Text>
        </Section>

        <Section title="保養排程" right={<Pressable accessibilityRole="button" onPress={() => { setSchedTitle(''); setSchedDays('90'); setSchedSheet(true); }} hitSlop={8} testID="schedule-add"><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="add" size={16} color={t.accent} /><Text style={[t.type.control, { color: t.accent }]}>新增</Text></View></Pressable>}>
          {!schedules.length ? <EmptyState icon="repeat" text="還沒有保養排程。例如冷氣每 90 天清洗濾網，到期前會提醒你。" /> : null}
          <SwipeGroup>
            {schedules.map((s) => {
              const body = (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{s.title}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]}>每 {s.intervalDays} 天・下次 {formatDate(s.nextDueAt)}</Text>
                  </View>
                  {s.nextDueAt <= today ? <Badge label="該保養了" tone="info" /> : null}
                </View>
              );
              return plansOn ? (
                <SwipeRow key={s.id} id={s.id} testID={`schedule-${s.title}`} actions={[{ label: '轉成待辦', icon: 'todo', onPress: () => toTodo(`${item.name}${s.title}`, s.nextDueAt < today ? today : s.nextDueAt, { module: 'inventory', kind: 'schedule', id: `${asset.id}:${s.id}`, label: `${item.name}・${s.title}` }) }]}>
                  {body}
                </SwipeRow>
              ) : (
                <Card key={s.id} style={{ padding: t.space[3] }}>{body}</Card>
              );
            })}
          </SwipeGroup>
        </Section>

        <CircleShareSection itemId={item.id} itemName={item.name} />

        <Section title="紀錄">
          {usesSinceMaintenance(events) > 0 ? <Text style={[t.type.caption, { color: t.c.ink2 }]} testID="asset-uses">上次保養後使用 {usesSinceMaintenance(events)} 次（計時器記錄）</Text> : null}
          {!events.length ? <EmptyState icon="service" text="還沒有紀錄。保養、維修、更換耗材都會記在這裡。" /> : null}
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
        {id ? <LinkedContacts type="item" id={id} /> : null}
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
        {(eventSheet?.type === 'Dispose' || eventSheet?.type === 'Sell') && others.length ? (
          <View style={{ gap: t.space[2] }}>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>換成哪一台（選填）</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} accessibilityRole="radiogroup">
              {others.slice(0, 12).map((o) => <Chip key={o.id} role="radio" label={o.name} selected={evReplace === o.id} onPress={() => setEvReplace(evReplace === o.id ? null : o.id)} testID={`replace-${o.name}`} />)}
            </View>
          </View>
        ) : null}
        {eventSheet?.type === 'Dispose' || eventSheet?.type === 'Sell' ? <Text style={[t.type.caption, { color: t.c.muted }]}>設備會改為「{eventSheet.type === 'Dispose' ? '已丟棄' : '已轉賣'}」並保留所有紀錄。</Text> : null}
      </BottomSheet>

      <BottomSheet visible={schedSheet} onClose={() => setSchedSheet(false)} title="新增保養排程" footer={<Button label="新增排程" block onPress={saveSchedule} testID="schedule-save" />}>
        <FormField label="名稱" value={schedTitle} onChangeText={setSchedTitle} placeholder="例：清洗濾網" testID="schedule-title" />
        <FormField label="每幾天一次" value={schedDays} onChangeText={(v) => setSchedDays(v.replace(/\D/g, ''))} keyboardType="number-pad" testID="schedule-days" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>從今天起算，下次 {schedDays && Number(schedDays) > 0 ? formatDate(nextDue(today, Number(schedDays))) : '—'}</Text>
      </BottomSheet>

      <BottomSheet visible={infoSheet} onClose={() => setInfoSheet(false)} title="編輯設備資料" footer={<Button label="儲存" block onPress={() => {
        if (warranty && !isIsoDate(warranty)) return;
        mutate(mutations.updateAsset(asset.id, { warrantyUntil: warranty || null, serialNumber: serial.trim() || null }));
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
        alternative={retired ? undefined : { label: '改為丟棄並保留紀錄', onPress: () => { const m = mutations.assetEvent(sync, asset, { type: 'Dispose', eventDate: today, description: '' }); if (typeof m !== 'string') { mutate(m); toast.show({ message: `已將「${item.name}」標記為丟棄`, onUndo: async () => mutate(m.undo) }); } setConfirmDelete(false); } }}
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
