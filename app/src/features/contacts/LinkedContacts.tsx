import type { LinkTarget } from '@home/shared';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Section } from '../../components';
import { Icon } from '../../components/Icon';
import { actionsOf, contactViews, emergencyContacts, linkedContacts } from '../../data/contacts';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { useModuleVisible } from '../ModuleLock';
import { ContactActions, openAction } from './ContactActions';

/** 物品／設備、車輛、行程頁的「聯絡人」區塊（冷氣維修師傅、保養廠）；通訊錄上鎖時不顯示 */
export function LinkedContacts({ type, id }: { type: LinkTarget; id: string }) {
  const t = useTheme();
  const router = useRouter();
  const visible = useModuleVisible();
  const { sync, me, openPrivate } = useSession();
  const list = useMemo(() => (visible('contacts') ? linkedContacts(contactViews(sync, me?.id ?? null, openPrivate), type, id) : []), [sync, me, openPrivate, type, id, visible]);
  if (!list.length) return null;
  return (
    <Section title="聯絡人" icon="contacts" testID="linked-contacts">
      {list.map((c) => (
        <View key={c.id} style={{ gap: t.space[1] }}>
          <Pressable accessibilityRole="link" onPress={() => router.push(`/contacts?open=${encodeURIComponent(c.id)}` as never)}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{c.name}</Text>
          </Pressable>
          <ContactActions actions={actionsOf(c)} testID={`linked-contact-${c.name}`} />
        </View>
      ))}
    </Section>
  );
}

/** 今天頁：緊急聯絡人一鍵撥號（通訊錄上鎖時不顯示） */
export function EmergencyDial() {
  const t = useTheme();
  const visible = useModuleVisible();
  const { sync, me, openPrivate } = useSession();
  const list = useMemo(() => (visible('contacts') ? emergencyContacts(contactViews(sync, me?.id ?? null, openPrivate)) : []), [sync, me, openPrivate, visible]);
  if (!list.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }} testID="emergency-dial">
      {list.slice(0, 4).map((c) => {
        const call = actionsOf(c).find((a) => a.kind === 'call')!;
        return (
          <Pressable key={c.id} accessibilityRole="link" accessibilityLabel={`緊急聯絡，${call.a11y}`} onPress={() => void openAction(call)} testID={`emergency-${c.name}`}
            {...({ dataSet: { url: call.url } } as object)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch, paddingHorizontal: t.space[3], borderRadius: t.radius.pill, backgroundColor: t.c.dangerTint }}>
            <Icon name="emergencyCall" size={18} color={t.c.danger} />
            <Text style={[t.type.label, { color: t.c.danger }]}>{c.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
