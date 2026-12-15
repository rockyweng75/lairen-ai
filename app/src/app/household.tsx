import { MODULE_REGISTRY, checkAdminRetention, checkUrlPolicy, parseRelayPair, countdownText, INVITE_TTL_CHOICES, PAIRING_TTL_MS, type Role } from '@home/shared';
import { useRouter } from 'expo-router';
import { useLocalSearchParams } from 'expo-router';
import { GuideLink } from '../features/GuideSheet';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Share, Switch, Text, View } from 'react-native';
import { removalKeyShareHint } from '../data/keyShare';
import { BackHeader, Badge, BottomSheet, Button, Card, Chip, ConfirmDialog, FormField, Icon, Notice, QrCode, Screen, Section, SettingsGroup, SettingsRow, TabBar, SwipeGroup, SwipeRow, useToast, type IconName } from '../components';
import { useConsent } from '../data/legal';
import { mutations } from '../data/mutations';
import { useSession } from '../data/session';
import { liveRows } from '../data/sync';
import { MODULE_ROUTE } from '../data/modules';
import { DriveSheet } from '../features/DriveSheet';
import { InviteScanner } from '../features/InviteScanner';
import { RelayStatus } from '../features/RelayStatus';
import { RelayDiscovery } from '../features/RelayDiscovery';
import { canDiscoverRelays, discoverRelays } from '../data/lanDiscovery';
import { SensitiveGate, useSensitiveScreen } from '../features/AppLock';
import { useTheme } from '../theme';

type HhTab = 'family' | 'sync' | 'modules' | 'other';
const HH_TABS: Array<{ value: HhTab; label: string }> = [{ value: 'family', label: '家人' }, { value: 'sync', label: '同步' }, { value: 'modules', label: '模組' }, { value: 'other', label: '其他' }];
interface MemberRow { id: string; displayName: string; role: Role }
interface ModuleRow { id: string; key: string; isEnabled: boolean }
const MODULE_ICON: Record<string, IconName> = { inventory: 'items', shopping: 'shopping', ledger: 'wallet', plans: 'calendar', vehicle: 'car', life: 'weather', pet: 'pet' };

/**
 * 家庭與設定（全家共用，#37；頁內分頁：家人｜同步｜模組｜其他，?tab= 指定、?setup= 切到同步）：成員、邀請、加入另一台裝置、同步方式、模組開關、通知設定、安全性（#56）、家庭名稱、離開家庭。
 * 邀請家人（QR Code）在設定同步方式後開放。從任何模組的模組選單進入。
 */
export default function HouseholdSettings() {
  const router = useRouter();
  const t = useTheme();
  const consent = useConsent();
  const toast = useToast();
  const { me, household, sync, mutate, leaveHousehold, secret, syncStatus, syncNow, configureRelay, disableSync, canInvite, newInviteCode, removeMember, deviceInviteCode, deviceRevoked, householdSecurity } = useSession();
  // #59 信任的自架環境：邀請碼可延長
  const [inviteTtl, setInviteTtl] = useState<number>(INVITE_TTL_CHOICES[0]);
  const [deviceCode, setDeviceCode] = useState<string | null>(null);
  const [deviceExp, setDeviceExp] = useState(0);
  // #57：家人邀請 15 分鐘有效、一次性；打開時產生，逾時或被用過就自動換新
  const [invite, setInvite] = useState<{ code: string; exp: string; nonce: string } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [confirmRemove, setConfirmRemove] = useState<MemberRow | null>(null);
  const [relaySheet, setRelaySheet] = useState(false);
  const [relayUrl, setRelayUrl] = useState('http://');
  const [relaySecret, setRelaySecret] = useState('');
  const [relayAlt, setRelayAltInput] = useState('');
  const [relayScan, setRelayScan] = useState(false);
  const [relayError, setRelayError] = useState<string | null>(null);
  const [relayBusy, setRelayBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [driveOpen, setDriveOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const isAdmin = household?.role === 'Admin';
  // 邀請碼、配對碼是敏感畫面：禁止截圖；App 鎖「只在敏感畫面」時要先解鎖
  const secureOpen = inviteOpen || !!deviceCode;
  const sensitive = useSensitiveScreen(secureOpen);
  useEffect(() => {
    if (!secureOpen) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [secureOpen]);
  const inviteUsed = !!invite && liveRows<{ inviteNonce?: string }>(sync, 'member').some((m) => m.inviteNonce === invite.nonce);
  useEffect(() => {
    if (!inviteOpen) return;
    if (!invite || inviteUsed || Date.parse(invite.exp) <= nowMs) {
      if (invite && inviteUsed) toast.show({ message: '邀請碼已經用過，已產生新的一組' });
      setInvite(newInviteCode(inviteTtl));
    }
  }, [inviteOpen, invite, inviteUsed, nowMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const inviteCode = invite?.code ?? null;
  // issue 105 貼上中繼設定網頁的配對內容（或掃描 QR）也可以
  const relayPair = parseRelayPair(relayUrl);
  const relayPolicy = relayPair ? null : relayUrl.trim().length > 'http://'.length ? checkUrlPolicy(relayUrl.trim(), 'sync') : null;
  const connectRelay = async (pairText?: string, found?: { url: string; code: string }) => {
    const pair = found ? { lan: found.url, code: found.code, wan: undefined } : parseRelayPair(pairText ?? relayUrl);
    setRelayBusy(true);
    setRelayError(null);
    try {
      if (pair) await configureRelay(pair.lan, undefined, { pair: pair.code, alt: pair.wan ?? relayAlt });
      else await configureRelay(relayUrl, relaySecret, { alt: relayAlt });
      setRelaySheet(false);
      toast.show({ message: '已連上家裡的伺服器，開始同步' });
    } catch (e) {
      setRelayError(e instanceof Error ? e.message : '連線失敗');
    } finally {
      setRelayBusy(false);
    }
  };
  // 首次設定選了同步方式：?setup=drive|relay 直接打開對應的設定
  const { setup, tab: tabParam } = useLocalSearchParams<{ setup?: string; tab?: string }>();
  const [tab, setTab] = useState<HhTab>(HH_TABS.some((x) => x.value === tabParam) ? (tabParam as HhTab) : setup ? 'sync' : 'family');
  useEffect(() => { if (HH_TABS.some((x) => x.value === tabParam)) setTab(tabParam as HhTab); }, [tabParam]);
  useEffect(() => {
    if (setup) setTab('sync');
    if (secret?.sync) return;
    if (setup === 'drive') setDriveOpen(true);
    else if (setup === 'relay') { setRelayError(null); setRelaySheet(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup]);

  const members = useMemo(
    () => liveRows<MemberRow>(sync, 'member').sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === 'Admin' ? -1 : 1)),
    [sync],
  );
  const modules = useMemo(() => new Map(liveRows<ModuleRow>(sync, 'module').map((m) => [m.key, m])), [sync]);
  const asMembers = members.map((m) => ({ userId: m.id, role: m.role }));

  const changeRole = (m: MemberRow) => {
    const role: Role = m.role === 'Admin' ? 'Member' : 'Admin';
    const reason = checkAdminRetention(asMembers, { kind: 'changeRole', userId: m.id, role });
    if (reason) return setError(reason);
    mutate(mutations.updateMember(m.id, { role }));
    toast.show({ message: `已將 ${m.displayName} 設為${role === 'Admin' ? '管理者' : '成員'}` });
  };
  const remove = async (m: MemberRow) => {
    setError(null);
    try {
      const r = await removeMember(m.id);
      if (r.rotated) {
        toast.show({ message: `已移除 ${m.displayName}，並更換家庭金鑰` });
        const lines: string[] = [];
        if (r.pending) lines.push('目前連不上同步管道：已在這台移除，連線後會自動完成換金鑰。');
        if (secret?.sync?.kind === 'gdrive') lines.push(`記得到 Google 雲端硬碟取消分享給 ${m.displayName}：對方讀不到新資料，但仍看得到資料夾裡的加密檔案。`);
        if (r.missingDevices.length) lines.push(`需要重新配對：${r.missingDevices.join('、')} 的裝置尚未登記，請他們重新加入。`);
        if (!r.pending) lines.push(`收到新金鑰的裝置：${r.recipients.length ? r.recipients.join('、') : '沒有其他裝置'}。看到不認識的裝置請告訴管理者。`);
        const hint = removalKeyShareHint(sync);
        if (hint) lines.push(hint);
        setError(lines.join('\n'));
      } else {
        toast.show({ message: `已移除 ${m.displayName}`, onUndo: async () => mutate(mutations.restoreMember(m.id)) });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '移除失敗');
    }
  };
  const leaveReason = me ? checkAdminRetention(asMembers, { kind: 'leave', userId: me.id }) : null;

  if (relayScan) {
    return (
      <InviteScanner hint="對準 NAS 設定網頁上的 QR Code" fallback="改用手動輸入"
        onScanned={(v) => {
          setRelayScan(false);
          if (!parseRelayPair(v)) { setRelayError('這不是同步中繼的 QR Code，請開啟 NAS 的設定網頁（/setup）'); return; }
          void connectRelay(v);
        }}
        onCancel={() => setRelayScan(false)} />
    );
  }

  return (
    <Screen>
      <BackHeader title="家庭與設定" />
      <Card testID="household-title" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <View style={{ width: 48, height: 48, borderRadius: t.radius.pill, backgroundColor: t.accentTint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="home" size={24} color={t.accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={[t.type.title, { color: t.c.ink }]} numberOfLines={1}>{household?.name ?? ''}</Text>
          <Text style={[t.type.caption, { color: t.c.ink2 }]}>{`${me?.displayName ?? ''}・${isAdmin ? '管理者' : '成員'}`}</Text>
        </View>
        {isAdmin ? (
          <Pressable accessibilityRole="button" accessibilityLabel="修改家庭名稱" onPress={() => setRenaming(household?.name ?? '')} hitSlop={8} testID="household-rename"
            style={{ width: 40, height: 40, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surfaceSubtle }}>
            <Icon name="pencil" size={18} color={t.c.ink2} />
          </Pressable>
        ) : null}
      </Card>
      {!me ? <Notice testID="removed-notice" text="你已被移出這個家庭，之後不會再收到新資料。可以到「家庭與設定」選「離開家庭」清除這台裝置上的資料。" /> : null}
      {deviceRevoked ? <Notice testID="device-revoked" text="這台裝置已被移除，已停止同步。本機資料保留；要清除這台的資料，請選「離開家庭」。" /> : null}
      {error ? <Notice text={error} testID="household-notice" /> : null}

      <TabBar value={tab} options={HH_TABS} onChange={setTab} testID="household-tab" />

      {tab === 'family' ? (
      <Section title={`家庭成員・${members.length} 人`}>
        <SwipeGroup>
          {members.map((m) => {
            const mine = m.id === me?.id;
            const body = (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <View style={{ width: 36, height: 36, borderRadius: t.radius.pill, backgroundColor: t.accentTint, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={[t.type.bodyStrong, { color: t.accent }]}>{m.displayName.slice(0, 1)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{m.displayName}{mine ? '（你）' : ''}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{m.role === 'Admin' ? '管理者' : '成員'}</Text>
                </View>
              </View>
            );
            if (!isAdmin || mine) {
              return (
                <View key={m.id} testID={`member-${m.displayName}`} style={{ backgroundColor: t.c.surface, borderColor: t.c.border, borderWidth: 1, borderRadius: t.radius.lg, minHeight: t.size.row, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>
                  {body}
                </View>
              );
            }
            return (
              <SwipeRow key={m.id} id={m.id} testID={`member-${m.displayName}`} actions={[{ label: m.role === 'Admin' ? '設為成員' : '設為管理者', icon: 'admin', onPress: () => changeRole(m) }, { label: '移除', icon: 'close', onPress: () => (secret?.sync ? setConfirmRemove(m) : remove(m)) }]}>
                {body}
              </SwipeRow>
            );
          })}
        </SwipeGroup>
        <SettingsGroup footer={canInvite ? undefined : '先到「同步」分頁設定同步方式，就能出示 QR Code 讓家人掃描加入。'}>
          <SettingsRow icon="qr" label="邀請家人" detail="出示 QR Code，15 分鐘內有效" disabled={!canInvite} onPress={() => { setInvite(null); setNowMs(Date.now()); setInviteOpen(true); }} testID="invite-open" />
          {canInvite && !deviceRevoked ? <SettingsRow icon="phone" label="加入我的另一台裝置" detail="沿用你的身分" onPress={async () => { setDeviceExp(Date.now() + PAIRING_TTL_MS); setNowMs(Date.now()); setDeviceCode(await deviceInviteCode()); }} testID="device-invite-open" /> : null}
          {me ? <SettingsRow icon="settings" label="我的裝置" onPress={() => router.push('/devices' as never)} testID="my-devices-open" /> : null}
        </SettingsGroup>
      </Section>

      ) : null}

      {tab === 'sync' ? (
      <Section testID="sync-section">
        {secret?.sync && secret.sync.kind !== 'lan' ? (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <Icon name={secret.sync.kind === 'relay' ? 'server' : 'cloud'} size={20} color={t.accent} />
              <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{secret.sync.kind === 'relay' ? '家裡的伺服器' : 'Google 雲端硬碟'}</Text>
              <Badge label={syncStatus.live ? '即時同步' : syncStatus.state === 'offline' ? '離線' : syncStatus.state === 'error' ? '失敗' : '已連線'} tone={syncStatus.state === 'error' ? 'danger' : syncStatus.state === 'offline' ? 'warning' : 'ok'} />
            </View>
            <Text selectable style={[t.type.caption, { color: t.c.muted }]}>{secret.sync.kind === 'relay' ? secret.sync.url : `資料夾 ${secret.sync.folderId}`}</Text>
            {secret.sync.kind === 'relay' ? <RelayStatus url={secret.sync.url} alt={secret.sync.alt} syncedAt={syncStatus.lastSyncAt} /> : null}
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="last-sync">
              {syncStatus.lastSyncAt ? `上次同步 ${new Date(syncStatus.lastSyncAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : '尚未同步'}
              {syncStatus.message ? `・${syncStatus.message}` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' }}>
              <Button label="立即同步" size="sm" variant="outline" onPress={() => syncNow()} testID="sync-now" />
              {secret.sync.kind === 'gdrive' && syncStatus.state === 'error' && /登入/.test(syncStatus.message ?? '') ? <Button label="重新登入 Google" size="sm" onPress={() => setDriveOpen(true)} testID="drive-relogin" /> : null}
              <Button label="停止同步" size="sm" variant="secondary" onPress={() => setConfirmStop(true)} />
            </View>
          </Card>
        ) : (
          <SettingsGroup footer="資料會用家庭金鑰加密後再傳出去，保管的地方看不到內容。">
            <SettingsRow icon="cloud" label="Google 雲端硬碟" detail="共用資料夾，用 Google 帳號登入" onPress={() => setDriveOpen(true)} testID="setup-drive" />
            <SettingsRow icon="server" label="家裡的伺服器" detail="自架同步中繼（電腦或 NAS）" onPress={() => { setRelayError(null); setRelaySheet(true); }} testID="setup-relay" />
            <SettingsRow icon="wifi" label="同一個 Wi-Fi" value="即將推出" disabled />
          </SettingsGroup>
        )}
      </Section>

      ) : null}

      {tab === 'modules' ? (
      <SettingsGroup testID="module-section" footer={`停用只隱藏入口，資料保留；至少保留一個模組。${isAdmin ? '' : '只有管理者可以變更。'}`}>
        {MODULE_REGISTRY.filter((d) => !d.comingSoon).map((d) => {
          const on = !!modules.get(d.key)?.isEnabled;
          return (
            <SettingsRow key={d.key} icon={MODULE_ICON[d.key] ?? 'more'} label={d.name} right={
              <Switch
                value={on}
                disabled={!isAdmin}
                onValueChange={(v) => {
                  const m = mutations.toggleModule(sync, d.key, v);
                  if (typeof m === 'string') return toast.show({ message: m });
                  mutate(m);
                  toast.show({ message: `已${v ? '啟用' : '停用'}${d.name}${v ? '' : '（資料保留）'}`, action: v && MODULE_ROUTE[d.key] ? { label: '前往', onPress: () => router.push(MODULE_ROUTE[d.key] as never), testID: `module-go-${d.key}` } : undefined, onUndo: async () => { const r = mutations.toggleModule(sync, d.key, !v); if (typeof r !== 'string') mutate(r); } });
                }}
                trackColor={{ true: t.accent, false: t.c.fieldBorder }}
                accessibilityLabel={d.name}
                testID={`module-toggle-${d.key}`}
              />
            } />
          );
        })}
      </SettingsGroup>

      ) : null}

      {tab === 'other' ? (<>
      <SettingsGroup title="通知與安全">
        <SettingsRow icon="bell" label="通知設定" onPress={() => router.push('/notification-settings')} testID="notify-settings-open" />
        <SettingsRow icon="admin" label="安全性" detail="安全等級、App 鎖、換手機" onPress={() => router.push('/security' as never)} testID="security-open" />
        <SettingsRow icon="assistant" label="讓手機 AI 使用來人" detail="Gemini 等手機 AI 查詢、送來待確認" onPress={() => router.push('/phone-ai' as never)} testID="phone-ai-open" />
        <SettingsRow icon="key" label="家人共用金鑰" detail="把自備的 AI 與生活資訊金鑰分享給家人" onPress={() => router.push('/key-share' as never)} testID="key-share-open" />
      </SettingsGroup>

      <SettingsGroup title="親友與聯絡人">
        <SettingsRow icon="family" label="親友圈" detail="和其他家庭互相借用物品" onPress={() => router.push('/circles' as never)} testID="circles-open" />
        <SettingsRow icon="contacts" label="通訊錄" onPress={() => router.push('/contacts' as never)} testID="contacts-open" />
      </SettingsGroup>

      <SettingsGroup title="說明與回饋" footer="日誌只存在這台裝置，送出前會讓你看過；名稱換成代號，金鑰與金額都會遮蔽。">
        <SettingsRow icon="tip" label="使用教學" onPress={() => router.push('/guides' as never)} testID="guides-open" />
        <SettingsRow icon="send" label="回報問題" onPress={() => router.push('/feedback' as never)} testID="feedback-open" />
        <SettingsRow icon="link" label="連結指令" detail="用網址直接開啟功能（進階）" onPress={() => router.push('/link-commands' as never)} testID="link-commands-open" />
      </SettingsGroup>

      <SettingsGroup title="關於">
        <SettingsRow icon="heart" label="支持開發" detail="全部功能免費，金額隨意" onPress={() => router.push('/support' as never)} testID="about-support" />
        <SettingsRow icon="roadmap" label="未來計畫" detail="接下來要做什麼、許願板" onPress={() => router.push('/support/roadmap' as never)} testID="about-roadmap" />
        <SettingsRow icon="document" label="服務條款" onPress={() => router.push('/legal/terms' as never)} testID="about-terms" />
        <SettingsRow icon="document" label="隱私權政策" onPress={() => router.push('/legal/privacy' as never)} testID="about-privacy" />
        <SettingsRow icon="document" label="開放原始碼授權" onPress={() => router.push('/legal/licenses' as never)} testID="about-licenses" />
        <SettingsRow icon="document" label="程式授權" onPress={() => router.push('/legal/license' as never)} testID="about-license" />
      </SettingsGroup>
      <Text style={[t.type.caption, { color: t.c.muted, paddingHorizontal: t.space[1] }]} testID="about-consent">{consent.record ? `你在 ${consent.record.at.slice(0, 10)} 同意了服務條款 ${consent.record.terms} 與隱私權政策 ${consent.record.privacy}（只記在這台裝置）` : ''}</Text>

      <SettingsGroup>
        <SettingsRow icon="close" label="離開家庭" detail="清除這台裝置上的家庭資料" tone="danger" right={<View />} onPress={() => setConfirmLeave(true)} testID="leave" />
      </SettingsGroup>

      </>) : null}

      <BottomSheet
        visible={relaySheet}
        onClose={() => setRelaySheet(false)}
        title="家裡的伺服器"
        testID="relay-sheet"
        footer={
          <Button
            label="連線並開始同步"
            block
            loading={relayBusy}
            testID="relay-save"
            onPress={() => void connectRelay()}
          />
        }
      >
        <Text style={[t.type.body, { color: t.c.ink2 }]}>在家裡的電腦或 NAS 執行同步中繼，用瀏覽器開它的設定網頁（http://NAS 的 IP:8787/setup），掃描上面的 QR Code。</Text>
        <Button label="掃描中繼 QR Code" icon="qr" block onPress={() => { setRelayError(null); setRelayScan(true); }} testID="relay-scan" />
        <GuideLink id="relay" label="怎麼架設？" />
        {relaySheet && canDiscoverRelays() ? <RelayDiscovery discover={discoverRelays} busy={relayBusy} onConnect={(url, code) => void connectRelay(undefined, { url, code })} /> : null}
        <Text style={[t.type.caption, { color: t.c.muted }]}>或手動輸入</Text>
        <FormField label="網址" value={relayUrl} onChangeText={setRelayUrl} autoCapitalize="none" keyboardType="url" placeholder="http://192.168.1.10:8787" testID="relay-url" />
        {relayPair ? <Notice tone="info" text={`已讀到配對內容：${relayPair.lan}${relayPair.wan ? `、外出用 ${relayPair.wan}` : ''}`} testID="relay-pair-read" /> : (
          <FormField label="管理密碼（伺服器有設定才需要）" value={relaySecret} onChangeText={setRelaySecret} secureTextEntry testID="relay-secret" />
        )}
        {relayPair?.wan ? null : <FormField label="外出用網址（選填）" value={relayAlt} onChangeText={setRelayAltInput} autoCapitalize="none" keyboardType="url" placeholder="https://nas.example.ts.net" testID="relay-alt-url" />}
        {relayPolicy && relayPolicy.ok && relayPolicy.plaintext && !householdSecurity.trustedActive ? <Notice text={relayPolicy.warning} testID="relay-plaintext" /> : null}
        {relayPolicy && !relayPolicy.ok ? <Text style={[t.type.caption, { color: t.c.muted }]}>{relayPolicy.reason}</Text> : null}
        <Text style={[t.type.caption, { color: t.c.muted }]}>建議用 HTTPS（自架 TLS 或 Tailscale）。http:// 只能用在家裡的網路（192.168.x.x、10.x.x.x 等），連線前會提示；外部網址一律需要 https://。</Text>
        {relayError ? <Notice text={relayError} /> : null}
      </BottomSheet>

      <DriveSheet visible={driveOpen} onClose={() => setDriveOpen(false)} onDone={(msg) => toast.show({ message: msg })} />

      <BottomSheet visible={inviteOpen} onClose={() => setInviteOpen(false)} title="邀請家人" testID="invite-sheet" footer={<Button label="完成" block onPress={() => setInviteOpen(false)} />}>
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} /> : (
          <>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>請家人打開 App，選「加入家人的家」掃描這個 QR Code。</Text>
            {inviteCode ? <QrCode value={inviteCode} testID="invite-qr" /> : null}
            <Text style={[t.type.bodyStrong, { color: t.c.ink, textAlign: 'center' }]} testID="invite-countdown">{invite ? `${countdownText(Date.parse(invite.exp) - nowMs)} 後失效・只能用一次` : ''}</Text>
            {householdSecurity.trustedActive ? (
              <View style={{ flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap', alignItems: 'center' }} accessibilityRole="radiogroup">
                <Text style={[t.type.control, { color: t.c.ink2 }]}>有效期限</Text>
                {INVITE_TTL_CHOICES.map((ms) => (
                  <Chip key={ms} role="radio" label={ms < 3600_000 ? '15 分鐘' : `${ms / 3600_000} 小時`} selected={inviteTtl === ms} onPress={() => { setInviteTtl(ms); setInvite(newInviteCode(ms)); }} testID={`invite-ttl-${ms / 60_000}`} />
                ))}
              </View>
            ) : null}
            <Notice tone="info" text={`QR Code 內含家庭金鑰，只給家人看。${householdSecurity.trustedActive && inviteTtl > INVITE_TTL_CHOICES[0] ? '信任的自架環境：可延長有效期限' : '15 分鐘內有效'}、用過就失效，會自動換新的一組。`} />
            <Button label="改用文字傳送" variant="outline" size="md" onPress={() => inviteCode && Share.share({ message: inviteCode }).catch(() => {})} />
            <Text selectable numberOfLines={2} style={[t.type.caption, { color: t.c.muted }]} testID="invite-text">{inviteCode}</Text>
          </>
        )}
      </BottomSheet>

      <BottomSheet visible={!!deviceCode} onClose={() => setDeviceCode(null)} title="加入我的另一台裝置" testID="device-invite-sheet" footer={<Button label="完成" block onPress={() => setDeviceCode(null)} />}>
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} /> : (
          <>
            <Text style={[t.type.body, { color: t.c.ink2 }]}>在你的另一台裝置打開 App，選「加入家人的家」掃描這個 QR Code。加入後會沿用你的身分，個人帳金鑰會加密轉過去。</Text>
            {deviceCode && deviceExp > nowMs ? <QrCode value={deviceCode} testID="device-invite-qr" /> : null}
            <Text style={[t.type.bodyStrong, { color: deviceExp > nowMs ? t.c.ink : t.c.danger, textAlign: 'center' }]} testID="device-invite-countdown">{deviceExp > nowMs ? `${countdownText(deviceExp - nowMs)} 後失效・只能用一次` : '已過期，請關閉後重新產生'}</Text>
            <Notice tone="info" text="只給自己的裝置掃描：10 分鐘內有效、只能用一次。QR Code 內含家庭金鑰與配對碼。" />
            <Text selectable numberOfLines={2} style={[t.type.caption, { color: t.c.muted }]} testID="device-invite-text">{deviceExp > nowMs ? deviceCode : ''}</Text>
          </>
        )}
      </BottomSheet>

      <ConfirmDialog
        visible={!!confirmRemove}
        title={`移除「${confirmRemove?.displayName ?? ''}」？`}
        message="會同時更換家庭金鑰與同步權杖：對方之後讀不到新資料，也不能再寫入。對方手機上既有的資料無法收回。這個動作不能復原，需要的話請重新邀請。"
        confirmLabel="移除並更換金鑰"
        onConfirm={() => { const m = confirmRemove!; setConfirmRemove(null); remove(m); }}
        onCancel={() => setConfirmRemove(null)}
      />

      <ConfirmDialog
        visible={confirmStop}
        title="停止同步？"
        message="這台裝置之後不會再和家人同步，資料仍保留在這台裝置。可以隨時重新設定。"
        confirmLabel="停止同步"
        onConfirm={async () => { setConfirmStop(false); await disableSync(); toast.show({ message: '已停止同步' }); }}
        onCancel={() => setConfirmStop(false)}
      />

      <BottomSheet visible={renaming !== null} onClose={() => setRenaming(null)} title="修改家庭名稱" footer={<Button label="儲存" block onPress={() => {
        if (!renaming?.trim() || !household) return;
        mutate(mutations.renameHousehold(household.id, renaming));
        toast.show({ message: `已改名為「${renaming.trim()}」` });
        setRenaming(null);
      }} />}>
        <FormField label="家庭名稱" value={renaming ?? ''} onChangeText={setRenaming} maxLength={30} />
      </BottomSheet>

      <ConfirmDialog
        visible={confirmLeave}
        blocked={!!leaveReason && members.length > 1}
        title="離開這個家？"
        message={leaveReason && members.length > 1 ? leaveReason : secret?.sync ? '這台裝置上的家庭資料會被清除，家人那邊的資料不受影響。' : '這台裝置上的家庭資料會被清除。尚未設定同步，資料無法復原。'}
        confirmLabel="離開並清除資料"
        onConfirm={async () => { setConfirmLeave(false); await leaveHousehold(); }}
        onCancel={() => setConfirmLeave(false)}
      />
    </Screen>
  );
}
