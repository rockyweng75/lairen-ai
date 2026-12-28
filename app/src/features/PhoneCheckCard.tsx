import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import {
  diagnosePhone, PHONE_PERMISSION_TEXT, PHONE_SCOPE_KEYS, phoneCheckSummary,
  type PhoneAction, type PhoneFinding, type PhoneGuide, type PhonePermission, type PhoneScope, type PhoneState,
} from '@home/shared';
import { Button, ConfirmDialog, type ToastOptions } from '../components';
import { Icon } from '../components/Icon';
import {
  applyPhoneAction, applyPhoneFixes, loadDeclined, loadPhoneNormal, openPhonePanel, permissionPanel, phoneSupported, readPhoneState, settlePermission,
} from '../data/phoneSettings';
import { useTheme } from '../theme';

type Loaded = { state: PhoneState; findings: PhoneFinding[] };

/**
 * ＃289 手機健檢卡（助手回覆）：在畫面上讀手機設定 → 判斷 → 能直接調的按一下調回、其他開系統設定並給大字步驟；
 * 回到 App 自動再檢查一次。調整後的提示列可以「復原」（調整前的值只在記憶體）。
 * 狀態不存進對話、不送出。給長輩看：一般語氣、字大、主要按鈕至少 56px。
 */
export function PhoneCheckCard({ scope, show }: { scope: PhoneScope; show: (o: ToastOptions) => void }) {
  const t = useTheme();
  const [data, setData] = useState<Loaded | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [guide, setGuide] = useState<{ key: string; guide: PhoneGuide } | null>(null);
  const [askPerm, setAskPerm] = useState<{ perm: PhonePermission; action: PhoneAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const [rechecked, setRechecked] = useState<string | null>(null);
  /** 去了系統設定（權限頁或引導頁），回來時要處理 */
  const away = useRef<{ kind: 'perm'; perm: PhonePermission; action: PhoneAction } | { kind: 'guide' } | null>(null);

  const load = useCallback(async (): Promise<Loaded | null> => {
    if (!phoneSupported()) { setUnsupported(true); return null; }
    const [state, normal, declined] = await Promise.all([readPhoneState(), loadPhoneNormal(), loadDeclined()]);
    if (!state) { setUnsupported(true); return null; }
    const next = { state, findings: diagnosePhone(state, normal, PHONE_SCOPE_KEYS[scope], { declined }) };
    setData(next);
    return next;
  }, [scope]);

  useEffect(() => { void load(); }, [load]);

  const toastFixes = (msg: string, undo: PhoneAction[]) => {
    if (!msg) return;
    show({ message: msg, onUndo: undo.length ? async () => { for (const u of undo) await applyPhoneAction(u); await load(); } : undefined });
  };

  // 從系統設定回來：權限頁 → 開了就直接調；引導頁 → 再檢查一次
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !away.current) return;
      const was = away.current;
      away.current = null;
      void (async () => {
        const prevBad = (data?.findings ?? []).filter((f) => f.status !== 'ok');
        const next = await load();
        if (was.kind === 'perm' && next) {
          if (await settlePermission(was.perm, next.state)) {
            const r = await applyPhoneFixes([was.action], next.state);
            toastFixes(r.toast, r.undo);
            await load();
          } else {
            // 沒打開：之後改成引導，不再要求
            await load();
          }
        } else if (next) {
          const fixed = prevBad.filter((f) => next.findings.find((n) => n.key === f.key)?.status === 'ok');
          setRechecked(fixed.length ? `好了，${fixed.map((f) => f.label).join('、')}已經恢復正常。` : '再檢查了一次。');
          setGuide(null);
        }
      })();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, load]);

  const openGuide = (g: PhoneGuide) => {
    away.current = { kind: 'guide' };
    if (!openPhonePanel(g.panel)) { away.current = null; show({ message: '打不開這個設定頁，請到手機的「設定」找' }); }
  };

  const runDirect = async (f: PhoneFinding) => {
    if (!data || f.fix?.kind !== 'direct') return;
    if (f.fix.needs) { setAskPerm({ perm: f.fix.needs, action: f.fix.action }); return; }
    setBusy(true);
    try {
      const r = await applyPhoneFixes([f.fix.action], data.state);
      if (!r.done.length && f.fix.guide) setGuide({ key: f.key, guide: f.fix.guide });
      toastFixes(r.toast, r.undo);
      await load();
    } finally { setBusy(false); }
  };

  /** 全部恢復正常：先調好能直接調的，剩下的一項一項帶去設定 */
  const runAll = async () => {
    if (!data) return;
    const bad = data.findings.filter((f) => f.status !== 'ok' && f.fix);
    const direct = bad.flatMap((f) => (f.fix?.kind === 'direct' && !f.fix.needs && f.fix.action.type !== 'keyboard' ? [f.fix.action] : []));
    setBusy(true);
    try {
      if (direct.length) {
        const r = await applyPhoneFixes(direct, data.state);
        toastFixes(r.toast, r.undo);
        await load();
        return;
      }
      const next = bad[0];
      if (!next?.fix) return;
      if (next.fix.kind === 'direct') await runDirect(next);
      else setGuide({ key: next.key, guide: next.fix.guide });
    } finally { setBusy(false); }
  };

  if (unsupported) {
    return (
      <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4] }} testID="phone-check-unsupported">
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>這台裝置不支援手機檢查</Text>
        <Text style={[t.type.body, { color: t.c.muted }]}>只有 Android 版 App 可以檢查手機設定。</Text>
      </View>
    );
  }
  if (!data) return <Text style={[t.type.caption, { color: t.c.muted }]} testID="phone-check-loading">檢查中…</Text>;

  const bad = data.findings.filter((f) => f.status !== 'ok');
  const ok = data.findings.filter((f) => f.status === 'ok');
  const directLeft = bad.some((f) => f.fix?.kind === 'direct' && !f.fix.needs && f.fix.action.type !== 'keyboard');
  const nextGuide = bad.find((f) => f.fix);
  const allLabel = directLeft ? '全部恢復正常' : nextGuide ? `下一項：${nextGuide.label}` : null;
  const showGuide = guide && bad.some((f) => f.key === guide.key) ? guide : null;

  return (
    <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[2] }} testID="phone-check">
      <Text style={[t.type.title, { color: t.c.ink }]} accessibilityRole="header">{scope === 'all' ? '手機健檢' : '手機檢查'}</Text>
      <Text style={[t.type.bodyStrong, { color: bad.length ? t.c.ink : t.c.inventory }]} testID="phone-check-summary">{rechecked ?? phoneCheckSummary(data.findings)}</Text>
      {bad.map((f) => (
        <View key={f.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2], borderTopWidth: 1, borderTopColor: t.c.divider }} testID={`phone-row-${f.key}`}>
          <View style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.md, backgroundColor: f.status === 'bad' ? t.c.dangerTint : t.c.warningTint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="warning" size={22} color={f.status === 'bad' ? t.c.danger : t.c.warning} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{f.label}</Text>
            <Text style={[t.type.body, { color: f.status === 'bad' ? t.c.danger : t.c.warning }]}>{f.detail}</Text>
          </View>
          {f.fix ? (
            <Button
              size="sm"
              label={f.fix.kind === 'direct' ? f.fix.button : '怎麼改'}
              variant={f.fix.kind === 'direct' ? 'primary' : 'outline'}
              disabled={busy}
              onPress={() => (f.fix!.kind === 'direct' ? void runDirect(f) : setGuide({ key: f.key, guide: f.fix!.guide }))}
              testID={`phone-fix-${f.key}`}
            />
          ) : null}
        </View>
      ))}
      {ok.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2], borderTopWidth: 1, borderTopColor: t.c.divider }} testID="phone-ok">
          <View style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.md, backgroundColor: t.c.inventoryTint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={22} color={t.c.inventory} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{bad.length ? `其他 ${ok.length} 項正常` : `${ok.length} 項都正常`}</Text>
            <Text style={[t.type.caption, { color: t.c.muted }]}>{ok.map((f) => f.label).join('、')}</Text>
          </View>
        </View>
      ) : null}
      {showGuide ? (
        <View style={{ backgroundColor: t.c.infoTint, borderRadius: t.radius.md, padding: t.space[3], gap: t.space[1] }} testID="phone-guide">
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>手機不讓 App 直接改，跟著做：</Text>
          {showGuide.guide.steps.map((s, i) => <Text key={i} style={[t.type.body, { color: t.c.ink }]}>{i + 1}. {s}</Text>)}
          <BigButton label={showGuide.guide.button} onPress={() => openGuide(showGuide.guide)} testID="phone-guide-open" />
        </View>
      ) : allLabel ? (
        <BigButton label={allLabel} onPress={() => void runAll()} disabled={busy} testID="phone-fix-all" />
      ) : null}
      <ConfirmDialog
        visible={!!askPerm}
        title={askPerm ? PHONE_PERMISSION_TEXT[askPerm.perm].title : ''}
        message={askPerm ? PHONE_PERMISSION_TEXT[askPerm.perm].body : ''}
        confirmLabel={askPerm ? PHONE_PERMISSION_TEXT[askPerm.perm].button : ''}
        onCancel={() => setAskPerm(null)}
        onConfirm={() => {
          const a = askPerm!;
          setAskPerm(null);
          away.current = { kind: 'perm', perm: a.perm, action: a.action };
          if (!openPhonePanel(permissionPanel(a.perm))) away.current = null;
        }}
      />
    </View>
  );
}

/** 給長輩按的大按鈕：至少 56px 高、字大 */
function BigButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({ minHeight: t.size.fab, borderRadius: t.radius.lg, backgroundColor: pressed ? t.c.inventoryStrong : t.c.inventory, alignItems: 'center', justifyContent: 'center', paddingHorizontal: t.space[4], marginTop: t.space[2], opacity: disabled ? 0.45 : 1 })}
    >
      <Text style={[t.type.title, { color: t.c.onAccent }]}>{label}</Text>
    </Pressable>
  );
}
