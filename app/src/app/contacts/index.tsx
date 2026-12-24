import { CONTACT_CATEGORIES, contactCategoryLabel, looksLikeVCard, normalizePhone, parseVCard, toVCard, type ContactCategory, type ContactFields, type ContactLink } from '@home/shared';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackHeader, Badge, BottomSheet, Button, Chip, EmptyState, Fab, fabClearance, FormField, Notice, SwipeGroup, SwipeRow, useToast } from '../../components';
import { Icon } from '../../components/Icon';
import { actionsOf, contactViews, filterContacts, type ContactView } from '../../data/contacts';
import { itemViews } from '../../modules/inventory/data';
import { mutations } from '../../data/mutations';
import { useSession } from '../../data/session';
import { liveRows } from '../../data/sync';
import { activeVehicles, vehicles } from '../../modules/vehicle/data';
import { isModuleOn } from '../../data/modules';
import { ContactActions } from '../../features/contacts/ContactActions';
import { useTheme } from '../../theme';

const CAT_ICON: Record<ContactCategory, Parameters<typeof Icon>[0]['name']> = {
  family: 'family', relative: 'user', medical: 'emergencyCall', school: 'calendar', repair: 'service', property: 'home', emergency: 'alert', other: 'contacts',
};

interface Form {
  editingId: string | null;
  member: boolean;
  name: string;
  category: ContactCategory;
  phones: string[];
  line: string;
  whatsapp: string;
  telegram: string;
  messenger: string;
  email: string;
  address: string;
  note: string;
  emergency: boolean;
  private: boolean;
  share: boolean;
  links: ContactLink[];
}
const blank = (): Form => ({ editingId: null, member: false, name: '', category: 'other', phones: [''], line: '', whatsapp: '', telegram: '', messenger: '', email: '', address: '', note: '', emergency: false, private: false, share: false, links: [] });
const fromContact = (c: Partial<ContactFields>, base: Form): Form => ({
  ...base, name: c.name ?? base.name, category: c.category ?? base.category, phones: c.phones?.length ? c.phones.map((p) => p.number) : [''],
  line: c.line ?? '', whatsapp: c.whatsapp ?? '', telegram: c.telegram ?? '', messenger: c.messenger ?? '', email: c.email ?? '', address: c.address ?? '', note: c.note ?? '', emergency: !!c.emergency, links: c.links ?? [],
});

/**
 * 家庭通訊錄（issue 106）：分類篩選；點一下展開動作圖示列（撥號、簡訊、LINE、WhatsApp、Telegram、Messenger、Email，只顯示有填的）；
 * 左滑編輯／刪除。私人聯絡人只有本人看得到；家人的聯絡方式由本人決定是否分享。
 */
export default function Contacts() {
  const t = useTheme();
  const toast = useToast();
  const params = useLocalSearchParams<{ open?: string; add?: string }>();
  const { sync, mutate, me, sealPrivate, openPrivate } = useSession();
  const all = useMemo(() => contactViews(sync, me?.id ?? null, openPrivate), [sync, me, openPrivate]);
  const [cat, setCat] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(params.open ?? null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string>();
  const [vcard, setVcard] = useState<string | null>(null);
  const [vcardNote, setVcardNote] = useState<string | null>(null);
  useEffect(() => { if (params.open) setOpen(params.open); }, [params.open]);
  useEffect(() => { if (params.add) { setError(undefined); setForm(blank()); } }, [params.add]);

  const cats = CONTACT_CATEGORIES.filter((c) => all.some((x) => x.category === c.key));
  const list = filterContacts(all, cat);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of itemViews(sync)) m.set(`item:${i.id}`, i.name);
    for (const v of vehicles(sync)) m.set(`vehicle:${v.id}`, v.name);
    for (const p of liveRows<{ id: string; title: string }>(sync, 'planEvent')) m.set(`plan:${p.id}`, p.title);
    return m;
  }, [sync]);
  // 可連結的對象：只列模組有開的；車輛只列使用中的（issue 165-B，已連結的舊車仍顯示在聯絡人上）
  const linkChoices = useMemo(() => [
    ...(isModuleOn(sync, 'inventory') ? itemViews(sync).filter((i) => i.trackingType === 'Asset').slice(0, 30).map((i) => ({ type: 'item' as const, id: i.id, label: i.name })) : []),
    ...(isModuleOn(sync, 'vehicle') ? activeVehicles(sync).slice(0, 10).map((v) => ({ type: 'vehicle' as const, id: v.id, label: v.name })) : []),
    ...(isModuleOn(sync, 'plans') ? liveRows<{ id: string; title: string }>(sync, 'planEvent').slice(0, 30).map((p) => ({ type: 'plan' as const, id: p.id, label: p.title })) : []),
  ], [sync]);
  // 已連結但不在選項裡的（停用的車、關閉模組的對象、已刪除）也列出，才取消得掉
  const formChoices = form ? [...linkChoices, ...form.links.filter((x) => !linkChoices.some((l) => l.type === x.type && l.id === x.id)).map((x) => ({ ...x, label: names.get(`${x.type}:${x.id}`) ?? '（已刪除）' }))] : linkChoices;

  const edit = (c: ContactView) => {
    setError(undefined);
    setForm(fromContact(c, { ...blank(), editingId: c.memberId ? null : c.id, member: !!c.memberId, private: c.private, share: c.shared }));
  };
  const save = () => {
    if (!form || !me) return;
    const input: Partial<ContactFields> = {
      name: form.name, category: form.category, phones: form.phones.filter((p) => p.trim()).map((number) => ({ number })),
      line: form.line, whatsapp: form.whatsapp, telegram: form.telegram, messenger: form.messenger, email: form.email, address: form.address, note: form.note,
      emergency: form.emergency, links: form.links,
    };
    const m = form.member
      ? mutations.saveMemberContact(sync, me.id, me.id, input, form.share, (v) => sealPrivate(v))
      : mutations.saveContact(sync, form.editingId, { ...input, private: form.private }, me.id, (v) => sealPrivate(v));
    if (typeof m === 'string') return setError(m);
    mutate(m);
    toast.show({ message: form.member ? (form.share ? '已更新聯絡方式，家人看得到' : '已更新聯絡方式，只有你看得到') : form.editingId ? `已更新「${form.name.trim()}」` : `已新增「${form.name.trim()}」` });
    if (!form.editingId && !form.member && m.ids?.id) setOpen(m.ids.id);
    setForm(null);
  };
  const remove = (c: ContactView) => {
    const m = mutations.deleteContact(sync, c.id, me?.id ?? null);
    if (typeof m === 'string') return toast.show({ message: m });
    mutate(m);
    toast.show({ message: `已刪除「${c.name}」`, onUndo: async () => mutate(mutations.restoreContact(c.id)) });
  };
  const shareVCard = async (c: ContactView) => {
    const text = toVCard(c);
    try {
      if (Platform.OS === 'web') throw new Error('web');
      await Share.share({ message: text, title: `${c.name}.vcf` });
    } catch {
      await Clipboard.setStringAsync(text).catch(() => null);
      toast.show({ message: `已複製「${c.name}」的 vCard` });
    }
  };
  const importVCard = () => {
    const cards = vcard && looksLikeVCard(vcard) ? parseVCard(vcard) : [];
    if (!cards.length) return setVcardNote('看不懂這段文字。請貼上以 BEGIN:VCARD 開頭的聯絡人資料。');
    setForm(fromContact(cards[0], { ...(form ?? blank()), category: form?.category ?? 'other' }));
    setVcard(null);
    setVcardNote(null);
    toast.show({ message: cards.length > 1 ? `已帶入第 1 位，共 ${cards.length} 位；其他請再貼一次` : `已帶入「${cards[0].name}」，確認後按儲存` });
  };

  const set = (p: Partial<Form>) => form && setForm({ ...form, ...p });

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[6], paddingBottom: fabClearance(t), gap: t.space[3] }} testID="contacts">
        <BackHeader title="通訊錄" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.space[2] }}>
          <Chip role="radio" label={`全部・${all.length}`} selected={cat === 'all'} onPress={() => setCat('all')} testID="contacts-cat-all" />
          {cats.map((c) => <Chip key={c.key} role="radio" label={c.label} selected={cat === c.key} onPress={() => setCat(c.key)} testID={`contacts-cat-${c.key}`} />)}
        </ScrollView>
        {!list.length ? <EmptyState icon="contacts" text="這個分類還沒有聯絡人。按右下 ＋ 新增。" /> : null}
        <SwipeGroup>
          {list.map((c) => {
            const expanded = open === c.id;
            const phone = c.phones.map((p) => normalizePhone(p.number)?.display).find(Boolean);
            const body = (
              <View style={{ gap: t.space[2], paddingVertical: t.space[1] }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                  <View style={{ width: 36, height: 36, borderRadius: t.radius.pill, backgroundColor: c.emergency ? t.c.dangerTint : t.c.surfaceSubtle, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={c.emergency ? 'emergencyCall' : CAT_ICON[c.category]} size={18} color={c.emergency ? t.c.danger : t.c.ink2} />
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[t.type.bodyStrong, { color: t.c.ink }]} numberOfLines={1}>{c.name}{c.mine && c.memberId ? '（我）' : ''}</Text>
                    <Text style={[t.type.caption, { color: t.c.muted }]} numberOfLines={1}>{[c.memberId ? '家人' : contactCategoryLabel(c.category), phone ?? (c.memberId && !c.mine && !c.shared ? '本人沒有分享聯絡方式' : null)].filter(Boolean).join('・')}</Text>
                  </View>
                  {c.private ? <Badge label="私人" tone="tag" /> : null}
                  {c.emergency ? <Badge label="緊急" tone="danger" /> : null}
                  {c.mine && c.memberId ? <Badge label={c.shared ? '已分享' : '只有我'} tone={c.shared ? 'ok' : 'neutral'} /> : null}
                  <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} color={t.c.muted} />
                </View>
                {expanded ? (
                  <View style={{ gap: t.space[2] }} testID={`contact-detail-${c.name}`}>
                    <ContactActions actions={actionsOf(c)} testID={`contact-actions-${c.name}`} />
                    {c.address ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>地址：{c.address}</Text> : null}
                    {c.note ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>{c.note}</Text> : null}
                    {c.links?.length ? <Text style={[t.type.caption, { color: t.c.ink2 }]}>連結：{c.links.map((l) => names.get(`${l.type}:${l.id}`)).filter(Boolean).join('、') || '（已刪除）'}</Text> : null}
                    {c.phones.length || c.email ? <Button label="分享 vCard" icon="share" size="sm" variant="outline" onPress={() => void shareVCard(c)} testID={`contact-vcard-${c.name}`} /> : null}
                  </View>
                ) : null}
              </View>
            );
            const toggle = () => setOpen(expanded ? null : c.id);
            // 別人的成員卡沒有左滑動作；自己的成員卡只能編輯
            if (c.memberId && !c.mine) {
              return (
                <Pressable key={c.id} accessibilityRole="button" accessibilityState={{ expanded }} onPress={toggle} testID={`contact-${c.name}`}
                  style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[3] }}>
                  {body}
                </Pressable>
              );
            }
            return (
              <SwipeRow key={c.id} id={c.id} testID={`contact-${c.name}`} onPress={toggle}
                actions={c.memberId ? [{ label: '編輯', icon: 'edit', onPress: () => edit(c) }] : [
                  { label: '編輯', icon: 'edit', onPress: () => edit(c) },
                  { label: '刪除', icon: 'delete', onPress: () => remove(c) },
                ]}>
                {body}
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        <Text style={[t.type.caption, { color: t.c.muted }]}>點聯絡人展開撥號、簡訊與通訊軟體；左滑編輯或刪除。撥號只會打開手機的撥號畫面，不會直接撥出。</Text>
      </ScrollView>
      <Fab label="新增聯絡人" onPress={() => { setError(undefined); setForm(blank()); }} testID="contact-add" />

      <BottomSheet visible={!!form} onClose={() => setForm(null)} title={form?.member ? '我的聯絡方式' : form?.editingId ? '編輯聯絡人' : '新增聯絡人'} testID="contact-sheet" footer={<Button label="儲存" block onPress={save} testID="contact-save" />}>
        {form ? (
          <>
            {!form.member && !form.editingId ? (
              <Button label="從手機聯絡人匯入（貼上 vCard）" icon="contacts" size="sm" variant="outline" onPress={() => { setVcard(''); setVcardNote(null); }} testID="contact-vcard-import" />
            ) : null}
            {vcard !== null ? (
              <View style={{ gap: t.space[2] }}>
                <Text style={[t.type.caption, { color: t.c.muted }]}>在手機的聯絡人 App 選一位 → 分享 → 複製文字（vCard），貼到這裡。不需要讀取通訊錄的權限，只會帶入你貼上的這一位。</Text>
                <FormField label="vCard" value={vcard} onChangeText={setVcard} multiline placeholder="BEGIN:VCARD…" autoCapitalize="none" error={vcardNote ?? undefined} testID="contact-vcard-text" />
                <Button label="帶入" size="sm" onPress={importVCard} testID="contact-vcard-apply" />
              </View>
            ) : null}
            {form.member ? null : <FormField label="名稱" value={form.name} onChangeText={(v) => set({ name: v })} placeholder="例：陳師傅（冷氣）" error={error} testID="contact-name" />}
            {form.member ? null : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {CONTACT_CATEGORIES.map((c) => <Chip key={c.key} role="radio" label={c.label} selected={form.category === c.key} onPress={() => set({ category: c.key })} testID={`contact-category-${c.key}`} />)}
              </View>
            )}
            {form.phones.map((p, i) => (
              <FormField key={i} label={i ? `電話 ${i + 1}` : '電話'} value={p} keyboardType="phone-pad" placeholder="0912-345-678 或 02-2345-6789" error={form.member && i === 0 ? error : undefined}
                onChangeText={(v) => set({ phones: form.phones.map((x, j) => (j === i ? v : x)) })} testID={`contact-phone-${i}`} />
            ))}
            {form.phones.length < 5 ? <Button label="再加一支電話" icon="add" size="sm" variant="secondary" onPress={() => set({ phones: [...form.phones, ''] })} testID="contact-phone-add" /> : null}
            <FormField label="LINE ID 或連結" value={form.line} onChangeText={(v) => set({ line: v })} autoCapitalize="none" placeholder="例：chen_fix88、@商家帳號" testID="contact-line" />
            <FormField label="WhatsApp（手機號碼）" value={form.whatsapp} onChangeText={(v) => set({ whatsapp: v })} keyboardType="phone-pad" testID="contact-whatsapp" />
            <FormField label="Telegram 使用者名稱" value={form.telegram} onChangeText={(v) => set({ telegram: v })} autoCapitalize="none" testID="contact-telegram" />
            <FormField label="Messenger 使用者名稱" value={form.messenger} onChangeText={(v) => set({ messenger: v })} autoCapitalize="none" testID="contact-messenger" />
            <FormField label="Email" value={form.email} onChangeText={(v) => set({ email: v })} keyboardType="email-address" autoCapitalize="none" testID="contact-email" />
            <FormField label="地址" value={form.address} onChangeText={(v) => set({ address: v })} testID="contact-address" />
            <FormField label="備註" value={form.note} onChangeText={(v) => set({ note: v })} multiline testID="contact-note" />
            {form.member ? (
              <>
                <Chip label="分享給家人" icon={form.share ? 'check' : undefined} selected={form.share} onPress={() => set({ share: !form.share })} testID="contact-share" />
                <Notice tone="info" text={form.share ? '家人的通訊錄會看到你填的聯絡方式。' : '預設不分享：只存在你自己的裝置（加密），家人只看到你的名字。已經分享過的內容，家人的裝置可能已收到。'} />
              </>
            ) : (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                  <Chip label="緊急聯絡人" icon={form.emergency ? 'check' : undefined} selected={form.emergency} onPress={() => set({ emergency: !form.emergency })} testID="contact-emergency" />
                  <Chip label="私人（只有我看得到）" icon={form.private ? 'check' : undefined} selected={form.private} onPress={() => set({ private: !form.private })} testID="contact-private" />
                </View>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{form.private ? '私人聯絡人用你的個人金鑰加密，只在你自己的裝置之間同步，家人看不到。' : '會同步給家人。緊急聯絡人會出現在生活資訊今天頁，一鍵撥號。'}</Text>
                {formChoices.length ? (
                  <View style={{ gap: t.space[1] }}>
                    <Text style={[t.type.label, { color: t.c.ink2 }]}>連結到設備、車輛或行程</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                      {formChoices.map((l) => {
                        const on = form.links.some((x) => x.type === l.type && x.id === l.id);
                        return <Chip key={`${l.type}:${l.id}`} icon={l.type === 'item' ? 'asset' : l.type === 'vehicle' ? 'car' : 'calendar'} label={l.label} selected={on}
                          onPress={() => set({ links: on ? form.links.filter((x) => !(x.type === l.type && x.id === l.id)) : [...form.links, { type: l.type, id: l.id }] })} testID={`contact-link-${l.label}`} />;
                      })}
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}
