import type { InvitationDto } from '@home/shared';
import { Text, View } from 'react-native';
import { useTheme } from '../theme';

export function InviteCode({ invite }: { invite: InvitationDto }) {
  const t = useTheme();
  const exp = new Date(invite.expiresAt);
  return (
    <View style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.xl, padding: t.space[5], alignItems: 'center', gap: t.space[2] }}>
      <Text selectable testID="invite-code" style={[t.type.code, { color: t.c.ink, letterSpacing: 6 }]}>{invite.code}</Text>
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        {exp.getMonth() + 1}/{exp.getDate()} 前有效・只能使用一次
      </Text>
    </View>
  );
}
