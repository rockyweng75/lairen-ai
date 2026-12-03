import { BACKUP_PART_LABEL, BACKUP_PARTS, passphraseProblem, pinCheckText, pinProblem, type BackupPart } from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Share, Switch, Text, View } from 'react-native';
import { BackHeader, BottomSheet, Button, Card, Chip, ConfirmDialog, FormField, Notice, QrCode, Screen, SegmentedControl, Section, useToast } from '../components';
import { getSecurityState, isDowngrade, LEVEL_INFO, levelProblem, setAppLock, setLockTimeout, setModuleLock, setRememberByok, setSecurityLevel, type AppLockSettings, type LockTimeout, type SecurityLevel, type SecurityState } from '../data/secrets';
import { authenticate, lockAvailable, TIMEOUT_OPTIONS, timeoutLabel } from '../data/appLock';
import { effectiveTimeout, isLockOn, lockableModules, lockMethodProblem, toggleModuleLock, type LockKey } from '../data/moduleLock';
import { clearPin, setPin as savePin, verifyPin } from '../data/pin';
import { currentWidgetData } from '../data/localStore';
import { refreshWidgets } from '../widgets/bridge';
import { clearErrorLog, errorLog, subscribeErrorLog, type ErrorEntry } from '../data/errorLog';
import { SensitiveGate, useAppLock, useSensitiveScreen } from '../features/AppLock';
import { readModuleLock } from '../data/secrets';
import { useSession } from '../data/session';
import { BACKUP_QR_MAX } from '../data/householdBackup';
import { useTheme } from '../theme';
import type { RelaySignState } from '../data/relayAuth';
import { deviceLabel, unknownRelayDevices } from '../data/devices';
import { householdRuleChange } from '../data/householdRules';
import { effectiveProtections, selfHostEligible, type DeviceTrust } from '@home/shared';

const LEVELS: SecurityLevel[] = ['basic', 'standard', 'enhanced', 'highest'];

/**
 * 安全性（#56、#57、#59）：安全等級（基本／標準／加強／最高）、本機資料加密狀態、App 鎖、
 * 網頁版提醒與「記住自備金鑰」、加密匯出家庭金鑰（換手機用）、錯誤紀錄（已遮蔽）。
 */
export default function SecuritySettings() {
  const t = useTheme();
  const toast = useToast();
  const { secret, exportBackup, household, identityHooks, relaySign, householdSecurity: hs, sync: data, deviceId: myDeviceId } = useSession();
  // #59 家庭規則：全家裝置的硬體證明狀態
  const [trust, setTrust] = useState<DeviceTrust[] | null>(null);
  const [ruleConfirm, setRuleConfirm] = useState<'attest-on' | 'selfhost-on' | null>(null);
  const loadTrust = useCallback(() => { if (household) void hs.trust().then(setTrust, () => setTrust([])); }, [household, hs]);
  useEffect(() => { loadTrust(); }, [loadTrust]);
  const unverified = (trust ?? []).filter((d) => d.status === 'unverified');
  const changeRule = async (patch: Parameters<typeof hs.setRule>[0], msg: string, lower = false) => {
    setRuleConfirm(null);
    // 降低保護（關閉硬體證明、開啟信任的自架環境、仍然信任）先驗證 App 鎖
    if (lower && lockOk?.ok && !(await authenticate('驗證以變更家庭安全規則')).ok) return;
    const err = hs.setRule(patch);
    if (err) return setError(err);
    toast.show({ message: msg });
    loadTrust();
  };
  const ruleChange = householdRuleChange(data);
  // #59 同步簽章（只有自架中繼）
  const [relayState, setRelayState] = useState<RelaySignState | null>(null);
  const [relayNote, setRelayNote] = useState<string | null>(null);
  const [confirmSigned, setConfirmSigned] = useState<boolean | null>(null);
  const loadRelay = useCallback(() => {
    if (!relaySign) { setRelayState(null); return; }
    setRelayNote(null);
    void relaySign.state().then(setRelayState, (e) => setRelayNote(e instanceof Error ? e.message : '連不上同步伺服器'));
  }, [relaySign]);
  useEffect(() => { loadRelay(); }, [loadRelay]);
  const applySigned = async (on: boolean) => {
    setConfirmSigned(null);
    if (!relaySign) return;
    try {
      // 關閉＝降低保護：先驗證 App 鎖
      if (!on && lockOk?.ok && !(await authenticate('驗證以關閉「只接受裝置簽章」')).ok) return;
      await relaySign.setSignedOnly(on);
      toast.show({ message: on ? '已改成只接受裝置簽章的同步請求' : '已關閉「只接受裝置簽章」' });
    } catch (e) {
      setRelayNote(e instanceof Error ? e.message : '設定失敗');
    }
    loadRelay();
  };
  const removeUnknown = async (deviceId: string) => {
    if (!relaySign) return;
    try {
      await relaySign.remove(deviceId);
      toast.show({ message: `已移除 ${deviceLabel(data, deviceId)}` });
    } catch (e) {
      setRelayNote(e instanceof Error ? e.message : '移除失敗');
    }
    loadRelay();
  };
  const approve = async (deviceId: string) => {
    if (!relaySign) return;
    try {
      await relaySign.approve(deviceId);
      toast.show({ message: `已核准 ${deviceLabel(data, deviceId)}` });
    } catch (e) {
      setRelayNote(e instanceof Error ? e.message : '核准失敗');
    }
    loadRelay();
  };
  const [state, setState] = useState<SecurityState | null>(null);
  const [confirm, setConfirm] = useState<SecurityLevel | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  // issue 112：擁有者決定要不要把自備金鑰、親友圈放進備份（預設都放；PIN 一律不放）
  const [parts, setParts] = useState<BackupPart[]>([...BACKUP_PARTS]);
  const sync = secret?.sync?.kind ?? null;
  const lock = useAppLock();
  const [lockOk, setLockOk] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [errors, setErrors] = useState<ErrorEntry[]>(errorLog());
  useEffect(() => { void lockAvailable().then(setLockOk); return subscribeErrorLog(() => setErrors(errorLog())); }, []);
  // 備份碼是敏感畫面：禁止截圖；App 鎖「只在敏感畫面」時先解鎖
  const sensitive = useSensitiveScreen(exportOpen);
  const changeLock = async (next: AppLockSettings | null) => {
    setError(null);
    try {
      // 開啟或修改前先驗證一次（確認這台的生物辨識可用）
      if (next && !(await authenticate('確認開啟 App 鎖')).ok) return;
      await setAppLock(next);
      await lock.reload();
      toast.show({ message: next ? `App 鎖：${next.mode === 'app' ? '開 App 時' : '只在敏感畫面'}・${next.timeoutMin === 0 ? '離開 App 就上鎖' : `背景 ${next.timeoutMin} 分鐘後上鎖`}` : '已關閉 App 鎖' });
    } catch (e) {
      setError(e instanceof Error ? e.message : '設定失敗');
    } finally {
      void refresh();
    }
  };

  // ── 模組上鎖（#94） ──
  const modules = lock.modules;
  const [pinSheet, setPinSheet] = useState(false);
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  // 關閉上鎖、變更或移除 PIN 前先驗證（有 PIN 用 PIN，否則用生物辨識／手機密碼）
  const [verify, setVerify] = useState<{ title: string } | null>(null);
  const [verifyPinText, setVerifyPinText] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const verifyDone = useRef<((ok: boolean) => void) | null>(null);
  const needsVerify = !!modules.settings || modules.pin;
  const confirmOwner = (title: string): Promise<boolean> => {
    if (!needsVerify) return Promise.resolve(true);
    if (!modules.pin) return authenticate(title).then((r) => { if (!r.ok) setError(r.reason); return r.ok; });
    setVerifyPinText('');
    setVerifyError(null);
    setVerify({ title });
    return new Promise((resolve) => { verifyDone.current = resolve; });
  };
  const closeVerify = (ok: boolean) => {
    setVerify(null);
    verifyDone.current?.(ok);
    verifyDone.current = null;
  };
  const submitVerify = async () => {
    const r = await verifyPin(verifyPinText);
    if (r && r.ok) return closeVerify(true);
    setVerifyPinText('');
    setVerifyError(r ? pinCheckText(r) : '還沒有設定 App 內 PIN');
  };
  const verifyWithDevice = async () => {
    const r = await authenticate(verify?.title);
    if (r.ok) closeVerify(true); else setVerifyError(r.reason);
  };
  const afterModuleChange = async (verified: LockKey[] = []) => {
    await modules.reload(verified);
    void currentWidgetData().then(refreshWidgets).catch(() => 0);
    void refresh();
  };
  const changeModule = async (key: LockKey, on: boolean) => {
    setError(null);
    try {
      if (!on && !(await confirmOwner('驗證以關閉模組上鎖'))) return;
      const cur = await readModuleLock();
      await setModuleLock(toggleModuleLock(cur, key, on, effectiveTimeout(cur, state?.appLock ?? null)));
      await afterModuleChange(on ? [] : [key]);
      const name = lockableModules().find((m) => m.key === key)?.name ?? '';
      toast.show({ message: on ? `已將「${name}」上鎖，進入時需要驗證` : `已取消「${name}」上鎖` });
    } catch (e) {
      setError(e instanceof Error ? e.message : '設定失敗');
    }
  };
  const changeTimeout = async (m: LockTimeout) => {
    setError(null);
    try {
      if (needsVerify ? !(await confirmOwner('驗證以修改解鎖有效時間')) : state?.appLock ? !(await authenticate('確認修改 App 鎖')).ok : false) return;
      await setLockTimeout(m);
      await lock.reload();
      await afterModuleChange();
      toast.show({ message: m === 0 ? '已改成離開 App 就上鎖' : `已改成背景 ${m} 分鐘後上鎖` });
    } catch (e) {
      setError(e instanceof Error ? e.message : '設定失敗');
    }
  };
  const openPinSheet = async () => {
    if (modules.pin && !(await confirmOwner('驗證以變更 PIN'))) return;
    setPin1('');
    setPin2('');
    setPinError(null);
    setPinSheet(true);
  };
  const savePinSheet = async () => {
    const problem = pinProblem(pin1, pin2);
    if (problem) return setPinError(problem);
    try {
      await savePin(pin1);
      setPinSheet(false);
      setPin1('');
      setPin2('');
      await afterModuleChange();
      toast.show({ message: '已設定 App 內 PIN' });
    } catch (e) {
      setPinError(e instanceof Error ? e.message : '設定失敗');
    }
  };
  const removePin = async () => {
    setError(null);
    if (modules.settings && !modules.device) return setError('這台裝置不能用指紋或手機密碼，移除 PIN 前請先取消所有模組上鎖');
    if (!(await confirmOwner('驗證以移除 PIN'))) return;
    await clearPin();
    await afterModuleChange();
    toast.show({ message: '已移除 App 內 PIN' });
  };
  const methodProblem = lockMethodProblem({ device: modules.device, pin: modules.pin });

  const refresh = useCallback(() => getSecurityState().then(setState, () => setState(null)), []);
  useEffect(() => { void refresh(); }, [refresh]);

  const apply = async (level: SecurityLevel) => {
    setConfirm(null);
    setError(null);
    // #59：往下切先驗證 App 鎖（沒有生物辨識或螢幕鎖的手機無法驗證，照舊切換）
    if (state && isDowngrade(state.level, level) && lockOk?.ok) {
      const v = await authenticate(`驗證以改成「${LEVEL_INFO[level].label}」`);
      if (!v.ok) return setError(v.reason ?? '驗證沒有通過，等級沒有改變');
    }
    setProgress('準備中');
    try {
      const r = await setSecurityLevel(level, { sync, identity: identityHooks, selfHost: hs.selfHost }, setProgress);
      toast.show({ message: `已改成「${LEVEL_INFO[level].label}」` });
      if (r.failed) setError(`有 ${r.failed} 筆資料解不開（可能是舊手機的資料），已保留原樣，同步時會從家人那邊再取得。`);
    } catch (e) {
      setError(e instanceof Error ? `切換沒有完成：${e.message}。下次開啟 App 會繼續。` : '切換沒有完成，下次開啟 App 會繼續。');
    } finally {
      setProgress(null);
      void refresh();
    }
  };

  const closeExport = () => {
    setExportOpen(false);
    setPass('');
    setPass2('');
    setPassError(null);
    setCode(null);
    setParts([...BACKUP_PARTS]);
  };
  const makeBackup = async () => {
    const problem = passphraseProblem(pass, pass2);
    if (problem) return setPassError(problem);
    setPassError(null);
    setBusy(true);
    try {
      setCode(await exportBackup(pass, parts));
      setPass('');
      setPass2('');
    } catch (e) {
      setPassError(e instanceof Error ? e.message : '產生失敗');
    } finally {
      setBusy(false);
    }
  };

  const protections = state ? effectiveProtections({ platform: state.platform, level: state.level, rule: hs.rule, sync: secret?.sync ?? null, marked: hs.marked, signedOnly: relayState?.me === 'registered' ? relayState.signedOnly : null }) : [];
  const web = state?.platform === 'web';
  const dataLine = !state ? '讀取中' : state.dataMode === 'encrypted' ? (state.done ? '已加密（AES-256-GCM）' : '加密中，下次開啟會繼續') : state.done ? '未加密（基本等級）' : '解除加密中，下次開啟會繼續';

  return (
    <Screen>
      <BackHeader title="安全性" />
      {web ? <Notice tone="info" text="網頁版較不安全，建議只在自己的電腦使用。加密金鑰鎖在這個瀏覽器裡，但同一個網站上的惡意程式或擴充功能仍可能讀到資料。" testID="security-web-notice" /> : null}
      {state?.weak ? <Notice text={`加密較弱：${state.weak}`} testID="security-weak" /> : null}
      {error ? <Notice text={error} testID="security-error" /> : null}
      {hs.notice ? <Notice text={hs.notice} testID="security-auto-notice" /> : null}
      {state?.identityLost ? <Notice text="這台手機安全晶片內的身分金鑰不見了（可能重設過手機或清除過資料），之後家人寄來的金鑰會解不開。請再選一次「最高」重新產生，或改回其他等級。" testID="security-identity-lost" /> : null}

      <Section title="安全等級" testID="security-levels">
        <Text style={[t.type.caption, { color: t.c.muted }]}>每台裝置各自設定。金鑰、權杖與自備金鑰在每個等級都加密保存。</Text>
        {LEVELS.map((lv) => {
          const info = LEVEL_INFO[lv];
          const problem = state ? levelProblem(lv, { platform: state.platform, sync, biometric: state.biometric, identity: state.identity, household: !!identityHooks, selfHost: hs.selfHost }) : '讀取中';
          const selected = state?.level === lv;
          const disabled = !!problem || !!progress;
          return (
            <Pressable
              key={lv}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled }}
              disabled={disabled || (selected && !(lv === 'highest' && state?.identityLost))}
              onPress={() => setConfirm(lv)}
              testID={`security-level-${lv}`}
            >
              <Card style={{ borderColor: selected ? t.accent : t.c.border, opacity: disabled && !selected ? 0.6 : 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink, flex: 1 }]}>{info.label}</Text>
                  {selected ? <Text style={[t.type.caption, { color: t.accent }]}>使用中</Text> : problem ? <Text style={[t.type.caption, { color: t.c.muted }]}>{problem}</Text> : null}
                </View>
                <Text style={[t.type.control, { color: t.c.ink2 }]}>{info.summary}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>代價：{info.cost}</Text>
                {lv === 'highest' && selected && state?.identityKind === 'hardware' ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="security-identity-state">身分金鑰：{state.identity.strongBox ? '獨立安全晶片（StrongBox）' : '手機安全區（TEE）'}</Text> : null}
              </Card>
            </Pressable>
          );
        })}
        <Text style={[t.type.caption, { color: t.c.muted }]} testID="security-data-state">本機資料：{progress ? `轉換中（${progress}）` : dataLine}</Text>
      </Section>

      {household ? (
        <Section title="家庭規則" testID="security-household-rules">
          <Text style={[t.type.caption, { color: t.c.muted }]}>全家共用，任何成員都可以設定，變更會同步給全家。{ruleChange ? `最近一次：${ruleChange.by ?? '家人'}・${ruleChange.at.slice(0, 10)}` : ''}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>新裝置加入需要硬體證明</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>用 Android 的硬體證明確認身分金鑰在安全晶片內（手機上離線驗證）。沒通過的裝置換金鑰時拿不到新金鑰。</Text>
            </View>
            <Switch
              value={hs.rule.requireAttestation}
              onValueChange={(v) => (v ? setRuleConfirm('attest-on') : void changeRule({ requireAttestation: false }, '已關閉「新裝置需要硬體證明」', true))}
              trackColor={{ true: t.accent, false: t.c.fieldBorder }}
              accessibilityLabel="新裝置加入需要硬體證明"
              testID="rule-attestation"
            />
          </View>
          {hs.rule.requireAttestation && hs.trustedActive ? <Text style={[t.type.caption, { color: t.c.muted }]}>信任的自架環境已開啟：目前不要求硬體證明。</Text> : null}
          {(trust ?? []).map((d) => (
            <View key={d.deviceId} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }} testID={`trust-${d.status}`}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.control, { color: t.c.ink }]}>{deviceLabel(data, d.deviceId)}</Text>
                <Text style={[t.type.caption, { color: d.status === 'verified' ? t.c.muted : t.c.danger }]}>
                  {d.status === 'verified' ? `已驗證・${d.level === 'strongbox' ? '獨立安全晶片' : '手機安全區'}` : `未驗證裝置・${d.reason ?? ''}`}
                </Text>
              </View>
              {d.status === 'unverified' && hs.rule.requireAttestation ? (
                <Chip
                  label="仍然信任"
                  selected={d.allowed}
                  onPress={() => void changeRule({ allowUnverified: d.allowed ? hs.rule.allowUnverified.filter((x) => x !== d.deviceId) : [...hs.rule.allowUnverified, d.deviceId] }, d.allowed ? '已取消信任這台裝置' : '已標記仍然信任這台裝置', !d.allowed)}
                  testID={`trust-allow-${d.deviceId}`}
                />
              ) : null}
            </View>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>信任的自架環境</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]} testID="rule-selfhost-hint">
                {hs.selfHost ? '同步目的地是家裡的伺服器：可放寬傳輸與驗證，資料加密不變。' : '同步網址是家裡的私有網段（或下面標記為自架）才能開啟。'}
              </Text>
            </View>
            <Switch
              value={hs.rule.trustedSelfHost}
              disabled={!hs.selfHost && !hs.rule.trustedSelfHost}
              onValueChange={(v) => (v ? setRuleConfirm('selfhost-on') : void changeRule({ trustedSelfHost: false }, '已關閉「信任的自架環境」'))}
              trackColor={{ true: t.accent, false: t.c.fieldBorder }}
              accessibilityLabel="信任的自架環境"
              testID="rule-selfhost"
            />
          </View>
          {secret?.sync?.kind === 'relay' && !selfHostEligible(secret.sync) ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
              <Text style={[t.type.control, { color: t.c.ink2, flex: 1 }]}>這台把同步網址標記為自架（例如 nas.local）</Text>
              <Switch value={hs.marked} onValueChange={(v) => void hs.setMarked(v)} trackColor={{ true: t.accent, false: t.c.fieldBorder }} accessibilityLabel="標記為自架" testID="rule-selfhost-mark" />
            </View>
          ) : null}
        </Section>
      ) : null}

      <Section title="目前實際生效的保護" testID="security-effective">
        {protections.map((p) => (
          <View key={p.key} style={{ gap: t.space[1] }} testID={`protect-${p.key}`}>
            <Text style={[t.type.control, { color: t.c.ink }]}>{p.on ? '開啟' : '未開啟'}・{p.label}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{p.detail}</Text>
          </View>
        ))}
      </Section>

      {relaySign ? (
        <Section title="同步簽章" testID="security-relay-sign">
          <Text style={[t.type.caption, { color: t.c.muted }]}>每個同步請求都由這台裝置的金鑰簽章（「最高」等級在安全晶片內），家裡的伺服器只存公鑰。開啟「只接受裝置簽章」後，只有權杖、沒有裝置金鑰的請求一律拒絕，偷到邀請碼或權杖也用不了。</Text>
          {relayNote ? <Text style={[t.type.caption, { color: t.c.danger }]} testID="relay-sign-note">{relayNote}</Text> : null}
          <Text style={[t.type.control, { color: t.c.ink2 }]} testID="relay-sign-me">
            這台裝置：{!relayState ? '確認中' : relayState.me === 'registered' ? '已登記' : relayState.me === 'pending' ? '等待家人核准' : '伺服器版本較舊，不支援簽章（照舊用權杖）'}
          </Text>
          {relayState?.me === 'registered' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>只接受裝置簽章</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>全家共用。已登記 {relayState.devices.length} 台裝置。</Text>
              </View>
              <Switch
                value={relayState.signedOnly}
                onValueChange={(v) => setConfirmSigned(v)}
                trackColor={{ true: t.accent, false: t.c.fieldBorder }}
                accessibilityLabel="只接受裝置簽章"
                testID="relay-signed-only"
              />
            </View>
          ) : null}
          {relayState?.me === 'registered' ? unknownRelayDevices(data, relayState.devices, myDeviceId).map((d) => (
            <View key={d.deviceId} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }} testID={`relay-unknown-${d.deviceId}`}>
              <View style={{ flex: 1 }}>
                <Text style={[t.type.body, { color: t.c.ink }]}>{deviceLabel(data, d.deviceId)}</Text>
                <Text style={[t.type.caption, { color: t.c.danger }]}>已登記但不是家人的裝置，不認得就移除</Text>
              </View>
              <Button label="移除" size="sm" variant="outline" onPress={() => void removeUnknown(d.deviceId)} testID={`relay-remove-${d.deviceId}`} />
            </View>
          )) : null}
          {relayState?.pending.map((d) => (
            <View key={d.deviceId} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: t.size.touch }}>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{deviceLabel(data, d.deviceId)} 要求同步</Text>
              <Button label="核准" size="sm" variant="outline" onPress={() => void approve(d.deviceId)} testID={`relay-approve-${d.deviceId}`} />
            </View>
          ))}
        </Section>
      ) : null}

      {web ? (
        <Section title="自備金鑰">
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.type.body, { color: t.c.ink }]}>在這台電腦記住自備金鑰</Text>
              <Text style={[t.type.caption, { color: t.c.muted }]}>線上模型、生活資訊的金鑰。關閉時只保留到關閉分頁為止。</Text>
            </View>
            <Switch
              value={state?.rememberByok ?? false}
              onValueChange={(v) => { void setRememberByok(v).then(() => { toast.show({ message: v ? '已記住自備金鑰' : '已改成只保留到關閉分頁' }); return refresh(); }); }}
              trackColor={{ true: t.accent, false: t.c.fieldBorder }}
              accessibilityLabel="在這台電腦記住自備金鑰"
              testID="security-remember-byok"
            />
          </View>
        </Section>
      ) : null}

      <Section title="App 鎖" testID="security-app-lock">
        <Text style={[t.type.caption, { color: t.c.muted }]}>用指紋、臉部或手機 PIN 解鎖。不開也可以，維持現在的樣子。</Text>
        {lockOk && !lockOk.ok ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="security-lock-unavailable">{lockOk.reason}</Text> : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
              <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>使用 App 鎖</Text>
              <Switch
                value={!!state?.appLock}
                disabled={!lockOk?.ok || state?.level === 'enhanced' || state?.level === 'highest'}
                onValueChange={(v) => void changeLock(v ? { mode: 'app', timeoutMin: 5 } : null)}
                trackColor={{ true: t.accent, false: t.c.fieldBorder }}
                accessibilityLabel="使用 App 鎖"
                testID="security-lock-toggle"
              />
            </View>
            {state?.appLock ? (
              <>
                <SegmentedControl
                  value={state.appLock.mode}
                  onChange={(mode) => void changeLock({ ...state.appLock!, mode })}
                  options={[{ value: 'app', label: '開 App 時' }, { value: 'sensitive', label: '只在敏感畫面' }]}
                  testID="security-lock-mode"
                />
                <Text style={[t.type.caption, { color: t.c.muted }]}>
                  {state.appLock.mode === 'app' ? '每次開 App 都要解鎖。' : '看個人帳、家庭金鑰匯出、邀請碼與自備金鑰時才要解鎖。'}
                  {state.level === 'enhanced' || state.level === 'highest' ? `「${LEVEL_INFO[state.level].label}」等級一律開 App 時解鎖。` : ''}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap' }} accessibilityRole="radiogroup">
                  <Text style={[t.type.control, { color: t.c.ink2 }]}>背景超過</Text>
                  {TIMEOUT_OPTIONS.map((m) => <Chip key={m} role="radio" label={timeoutLabel(m)} selected={state.appLock!.timeoutMin === m} onPress={() => void changeTimeout(m)} testID={`security-lock-timeout-${m}`} />)}
                  <Text style={[t.type.control, { color: t.c.ink2 }]}>重新上鎖</Text>
                  <Text style={[t.type.caption, { color: t.c.muted, width: '100%' }]}>模組上鎖也用這個時間。</Text>
                </View>
              </>
            ) : null}
          </>
        )}
        <Text style={[t.type.caption, { color: t.c.muted }]}>邀請碼、備份碼、自備金鑰與個人帳畫面不能截圖，最近使用的 App 畫面也不會顯示內容（Android）。</Text>
      </Section>

      <Section title="模組上鎖" testID="security-module-lock">
        <Text style={[t.type.caption, { color: t.c.muted }]}>每個模組各自設定「進入時需要驗證」，適合和小孩共用手機。鎖只影響這台裝置的顯示與操作，不影響同步；個人帳維持原本的鎖。上鎖的模組不會在摘要、通知、推播、桌面小工具與助手顯示內容。</Text>
        {methodProblem ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="module-lock-method">{methodProblem}</Text> : null}
        {lockableModules().map((m) => (
          <View key={m.key} style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch }}>
            <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{m.name}</Text>
            <Switch
              value={isLockOn(modules.settings, m.key)}
              disabled={!!methodProblem && !isLockOn(modules.settings, m.key)}
              onValueChange={(v) => void changeModule(m.key, v)}
              trackColor={{ true: t.accent, false: t.c.fieldBorder }}
              accessibilityLabel={`${m.name}進入時需要驗證`}
              testID={`module-lock-${m.key}`}
            />
          </View>
        ))}
        {modules.settings && !state?.appLock ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], flexWrap: 'wrap' }} accessibilityRole="radiogroup">
            <Text style={[t.type.control, { color: t.c.ink2 }]}>背景超過</Text>
            {TIMEOUT_OPTIONS.map((m) => <Chip key={m} role="radio" label={timeoutLabel(m)} selected={modules.settings!.timeoutMin === m} onPress={() => void changeTimeout(m)} testID={`module-lock-timeout-${m}`} />)}
            <Text style={[t.type.control, { color: t.c.ink2 }]}>重新上鎖</Text>
          </View>
        ) : modules.settings ? <Text style={[t.type.caption, { color: t.c.muted }]}>解鎖有效時間與 App 鎖相同（{timeoutLabel(state!.appLock!.timeoutMin)}）。</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: t.size.touch, gap: t.space[2] }}>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.body, { color: t.c.ink }]}>App 內 PIN</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]} testID="pin-state">{modules.pin ? '已設定・4–6 位數字，錯 5 次要等 30 秒' : '沒有生物辨識的裝置或小孩共用時使用'}</Text>
          </View>
          <Button label={modules.pin ? '變更' : '設定 PIN'} size="sm" variant="outline" onPress={() => void openPinSheet()} testID="pin-open" />
          {modules.pin ? <Button label="移除" size="sm" variant="danger-outline" onPress={() => void removePin()} testID="pin-remove" /> : null}
        </View>
      </Section>

      <Section title="錯誤紀錄" testID="security-error-log">
        <Text style={[t.type.caption, { color: t.c.muted }]}>只存在這次開啟的記憶體（最多 50 筆），金鑰、權杖、發票號碼、Email、電話與金額都已遮蔽。回報問題時會附上這份。</Text>
        {errors.length ? (
          <>
            <Text selectable style={[t.type.caption, { color: t.c.ink2 }]} testID="error-log-preview">{errors.slice(-10).map((e) => `${e.at.slice(11, 19)} ${e.text}`).join('\n\n')}</Text>
            <Button label="清除" size="sm" variant="outline" onPress={() => clearErrorLog()} testID="error-log-clear" />
          </>
        ) : <Text style={[t.type.caption, { color: t.c.muted }]} testID="error-log-empty">目前沒有錯誤。</Text>}
      </Section>

      <Section title="換手機">
        <Text style={[t.type.caption, { color: t.c.muted }]}>
          {web ? '' : '這台手機的資料不會跟著 Android 備份。'}換手機時可以請家人的裝置重新同步，或先在這裡加密匯出家庭金鑰，新手機在「加入家庭」貼上備份碼並輸入通關密語。
        </Text>
        <Button label="加密匯出家庭金鑰" icon="key" variant="outline" size="md" disabled={!household || !secret} onPress={() => setExportOpen(true)} testID="backup-open" />
      </Section>

      <ConfirmDialog
        visible={!!confirm}
        title={confirm ? `改成「${LEVEL_INFO[confirm].label}」？` : ''}
        message={confirm ? `${LEVEL_INFO[confirm].summary}\n\n代價：${LEVEL_INFO[confirm].cost}\n\n不可復原的情況：${LEVEL_INFO[confirm].irreversible}\n\n${state && isDowngrade(state.level, confirm) ? '往下切換前要先驗證 App 鎖。' : '建議先「加密匯出家庭金鑰」。'}會在這台裝置就地轉換現有資料，過程中可以關閉 App，下次開啟會繼續。` : ''}
        confirmLabel="切換"
        onConfirm={() => confirm && void apply(confirm)}
        onCancel={() => setConfirm(null)}
      />

      <ConfirmDialog
        visible={ruleConfirm === 'attest-on'}
        title="新裝置加入需要硬體證明？"
        message={`全家共用。之後換家庭金鑰、轉交個人帳金鑰時，沒通過硬體證明的裝置拿不到新金鑰（可以逐台標記「仍然信任」）。\n\n目前未驗證的裝置：${unverified.length ? unverified.map((d) => deviceLabel(data, d.deviceId)).join('、') : '沒有'}\n\n代價：沒有安全晶片或沒選「最高」的裝置，下次換金鑰後無法同步，要改成「最高」或請家人標記仍然信任。\n不可復原的情況：被排除的裝置錯過的那一版金鑰，只能請家人重新邀請。`}
        confirmLabel="開啟"
        onConfirm={() => void changeRule({ requireAttestation: true }, '已開啟「新裝置需要硬體證明」')}
        onCancel={() => setRuleConfirm(null)}
      />

      <ConfirmDialog
        visible={ruleConfirm === 'selfhost-on'}
        title="信任的自架環境？"
        message={'全家共用，只影響傳輸與驗證，不影響資料加密。\n\n會放寬：私有網段的 http:// 不再每次提示（仍禁止公網 http）、不要求同步請求裝置簽章與新裝置硬體證明、邀請碼可延長到 24 小時。\n\n維持不變：手機本機加密、同步資料端對端加密、自備金鑰主機白名單、記錄遮罩。\n\n代價：家裡網路上的其他裝置、拿到邀請碼的人比較容易連進家裡的伺服器。同步網址改成公網時會自動關閉並通知全家。'}
        confirmLabel="開啟"
        onConfirm={() => void changeRule({ trustedSelfHost: true }, '已開啟「信任的自架環境」', true)}
        onCancel={() => setRuleConfirm(null)}
      />

      <ConfirmDialog
        visible={confirmSigned !== null}
        title={confirmSigned ? '只接受裝置簽章？' : '關閉「只接受裝置簽章」？'}
        message={confirmSigned
          ? '全家共用：開啟後，還沒更新 App 的裝置、沒登記的裝置都無法同步；新裝置加入時要由家人在這裡核准。\n\n不可復原的情況：所有已登記的裝置都遺失或重設時，只能由伺服器管理者手動關閉。'
          : '關閉後，只有權杖（例如被偷走的邀請碼）也能同步。需要先驗證 App 鎖。'}
        confirmLabel={confirmSigned ? '開啟' : '關閉'}
        onConfirm={() => confirmSigned !== null && void applySigned(confirmSigned)}
        onCancel={() => setConfirmSigned(null)}
      />

      <BottomSheet
        visible={exportOpen}
        onClose={closeExport}
        title="加密匯出家庭金鑰"
        testID="backup-sheet"
        footer={code ? <Button label="完成" block onPress={closeExport} testID="backup-done" /> : <Button label="產生備份碼" block loading={busy} onPress={() => void makeBackup()} testID="backup-create" />}
      >
        {sensitive.locked ? <SensitiveGate onUnlock={() => void sensitive.unlock()} /> : code ? (
          <>
            <Text style={[t.type.control, { color: t.c.ink2 }]}>新手機在「加入家庭」掃描或貼上這個備份碼，再輸入通關密語。</Text>
            {code.length <= BACKUP_QR_MAX ? <QrCode value={code} testID="backup-qr" /> : <Notice tone="info" text="備份內容較多，無法顯示成 QR Code。請用「分享備份碼」存到安全的地方，新手機再貼上文字。" testID="backup-no-qr" />}
            <Text selectable numberOfLines={3} style={[t.type.caption, { color: t.c.muted }]} testID="backup-text">{code}</Text>
            <Button label="分享備份碼" variant="outline" size="md" onPress={() => void Share.share({ message: code }).catch(() => 0)} testID="backup-share" />
            <Notice tone="info" text="備份碼加上通關密語就能取得家庭金鑰與同步權杖。請和通關密語分開保存；忘記通關密語就無法還原。" />
          </>
        ) : (
          <>
            <Text style={[t.type.control, { color: t.c.ink2 }]}>備份碼包含家庭金鑰、同步設定與你的個人帳金鑰，不含這台裝置的私鑰。</Text>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>一併放入</Text>
            {BACKUP_PARTS.map((k) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.touch }}>
                <Text style={[t.type.body, { color: t.c.ink, flex: 1 }]}>{BACKUP_PART_LABEL[k]}</Text>
                <Switch value={parts.includes(k)} onValueChange={(on) => setParts((x) => (on ? [...new Set([...x, k])] : x.filter((y) => y !== k)))} accessibilityLabel={BACKUP_PART_LABEL[k]} testID={`backup-part-${k}`} />
              </View>
            ))}
            <Text style={[t.type.caption, { color: t.c.muted }]}>沒放入的項目換手機後要重新設定：自備金鑰要重新輸入、親友圈要請親友重新邀請。App 內 PIN、App 鎖與模組上鎖不會放進備份，換手機後重新設定即可；分享給家人的金鑰也要在新手機重新開啟分享。</Text>
            <FormField label="通關密語" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" hint="至少 10 個字，建議用一句只有你知道的話" testID="backup-pass" />
            <FormField label="再輸入一次" value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" error={passError ?? undefined} testID="backup-pass2" />
            <Text style={[t.type.caption, { color: t.c.muted }]}>產生時需要幾秒鐘（加密用的運算故意比較慢，讓別人難以猜出通關密語）。</Text>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        visible={pinSheet}
        onClose={() => setPinSheet(false)}
        title={modules.pin ? '變更 App 內 PIN' : '設定 App 內 PIN'}
        testID="pin-sheet"
        footer={<Button label="儲存 PIN" block onPress={() => void savePinSheet()} testID="pin-save" />}
      >
        <Text style={[t.type.control, { color: t.c.ink2 }]}>模組上鎖時可以用這組 PIN 解鎖。只存在這台裝置（加密保存雜湊），不會同步給家人。</Text>
        <FormField label="PIN（4–6 位數字）" value={pin1} onChangeText={(v) => setPin1(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} testID="pin-new" />
        <FormField label="再輸入一次" value={pin2} onChangeText={(v) => setPin2(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} error={pinError ?? undefined} testID="pin-confirm" />
        <Text style={[t.type.caption, { color: t.c.muted }]}>忘記 PIN 時可以用指紋、臉部或手機密碼重設；都不能用時只能清除 App 資料。</Text>
      </BottomSheet>

      <BottomSheet
        visible={!!verify}
        onClose={() => closeVerify(false)}
        title={verify?.title ?? '驗證'}
        testID="verify-sheet"
        footer={<Button label="確認" block disabled={verifyPinText.length < 4} onPress={() => void submitVerify()} testID="verify-pin-submit" />}
      >
        <FormField label="App 內 PIN" value={verifyPinText} onChangeText={(v) => setVerifyPinText(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} error={verifyError ?? undefined} testID="verify-pin" />
        {modules.device ? <Button label="用指紋或手機密碼" variant="outline" size="md" onPress={() => void verifyWithDevice()} testID="verify-device" /> : null}
      </BottomSheet>
    </Screen>
  );
}
