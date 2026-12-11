import { PLAY_STORE_MARKET_URL, PLAY_STORE_URL, SPONSOR_URL, goalViews } from '@home/shared';
import { useRouter } from 'expo-router';
import { Linking, Platform, Share, Text, View } from 'react-native';
import { BackHeader, Button, Card, Screen, Section } from '../../components';
import { SettingsGroup, SettingsRow } from '../../components/SettingsList';
import { updatedLabel, useSupportPublic } from '../../features/useSupport';
import { useTheme } from '../../theme';

/**
 * 支持開發（#55）：自由贊助、集資目標、其他支持方式。
 * - App 功能全部免費，贊助不解鎖任何功能；只放在設定「關於」，不主動跳提示
 * - 網頁版：外部贊助連結（金額可自訂）；Android：Google Play 贊助在 #55-B 接上，現在先顯示準備中
 */
export default function SupportScreen() {
  const t = useTheme();
  const router = useRouter();
  const pub = useSupportPublic();
  const goals = goalViews(pub.data);
  const updated = updatedLabel(pub.data?.updatedAt);
  const openStore = () => {
    if (Platform.OS === 'android') void Linking.openURL(PLAY_STORE_MARKET_URL).catch(() => Linking.openURL(PLAY_STORE_URL).catch(() => 0));
    else void Linking.openURL(PLAY_STORE_URL).catch(() => 0);
  };
  const share = () => void Share.share({ message: `來人 AI：一家人共用的居家管理 App，免費、不用帳號。${PLAY_STORE_URL}` }).catch(() => 0);

  return (
    <Screen>
      <BackHeader title="支持開發" />
      <View style={{ backgroundColor: t.c.inventoryTint, borderRadius: t.radius.lg, padding: t.space[4], gap: t.space[1] }} testID="support-hero">
        <Text style={[t.type.title, { color: t.c.inventoryStrong }]}>全部功能免費</Text>
        <Text style={[t.type.body, { color: t.c.ink2 }]}>沒有廣告、沒有帳號，資料只在你家的裝置上。如果它幫上忙，歡迎支持開發，讓它繼續更新。</Text>
      </View>

      <Section title="自由贊助" icon="heart" testID="support-donate">
        <Text style={[t.type.body, { color: t.c.ink2 }]}>金額隨意，一次性、可以重複贊助。贊助不會解鎖任何功能，贊助者可以參加許願板。</Text>
        {Platform.OS === 'web' ? (
          <Button label="前往 GitHub Sponsors 贊助" icon="open" block onPress={() => void Linking.openURL(SPONSOR_URL).catch(() => 0)} testID="support-sponsor" />
        ) : (
          <Text style={[t.type.caption, { color: t.c.muted }]} testID="support-play-soon">Google Play 贊助準備中，App 上架後開放。</Text>
        )}
        <Text style={[t.type.caption, { color: t.c.muted }]}>開發者看不到你的姓名或付款資料；贊助紀錄只存在這台裝置，不同步給家人。</Text>
      </Section>

      <Section title="集資目標" icon="goal" right={updated ? <Text style={[t.type.caption, { color: t.c.muted }]}>{updated}</Text> : undefined} testID="support-goals">
        <Text style={[t.type.caption, { color: t.c.muted }]}>依序進行，進度由開發者每月更新。</Text>
        {goals.map((g, i) => (
          <View key={g.goal.id} style={{ gap: t.space[1], paddingTop: i ? t.space[3] : 0, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.divider }} testID={`support-goal-${g.goal.id}`}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{`${i + 1}. ${g.goal.title}`}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{g.goal.description}</Text>
            {g.percent !== null ? (
              <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: g.percent }} style={{ height: t.space[2], borderRadius: t.radius.pill, backgroundColor: t.c.surfaceSubtle, overflow: 'hidden' }}>
                <View style={{ width: `${g.percent}%`, height: '100%', backgroundColor: t.c.inventory, borderRadius: t.radius.pill }} />
              </View>
            ) : null}
            <Text style={[t.type.caption, { color: g.percent === null ? t.c.muted : t.c.ink2 }]} testID={`support-goal-${g.goal.id}-label`}>{g.label}</Text>
          </View>
        ))}
      </Section>

      <SettingsGroup title="其他支持方式">
        <SettingsRow icon="star" label="在 Google Play 給評分" detail="最直接的幫忙" onPress={openStore} testID="support-rate" />
        <SettingsRow icon="send" label="回報問題" detail="不需要帳號，送出前先預覽" onPress={() => router.push('/feedback' as never)} testID="support-feedback" />
        <SettingsRow icon="share" label="推薦給朋友" detail="分享 App 連結" onPress={share} testID="support-share" />
      </SettingsGroup>

      <Card>
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          <View style={{ flex: 1 }}><Button label="看未來計畫" icon="roadmap" variant="outline" size="md" block onPress={() => router.push('/support/roadmap' as never)} testID="support-roadmap" /></View>
          <View style={{ flex: 1 }}><Button label="看許願板" icon="tip" variant="outline" size="md" block onPress={() => router.push('/support/wishes' as never)} testID="support-wishes" /></View>
        </View>
      </Card>
    </Screen>
  );
}
