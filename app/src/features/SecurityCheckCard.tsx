import {
  assessSecurity, DEVELOPER_STEPS, removeSteps, SECURITY_GUIDES, SECURITY_LIMIT_NOTE, securitySummary,
  type SecurityFinding, type SecurityGuideKey, type SecurityKind, type SecurityReport,
} from '@home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { Button, type ToastOptions } from '../components';
import { Icon, type IconName } from '../components/Icon';
import { call165, loadKnown, markKnown, openAppInfo, openSecurityPanel, readSecurityState, securitySupported, unmarkKnown } from '../data/phoneSecurity';
import { useTheme } from '../theme';
import { BigButton } from './BigButton';

/** 每種權限的圖示 */
export const SECURITY_KIND_ICON: Record<SecurityKind, IconName> = { accessibility: 'accessibility', admin: 'deviceAdmin', sms: 'sms', dialer: 'phone', notification: 'notifyAccess', developer: 'usb' };

/**
 * ＃292 可疑權限健檢卡（助手回覆）：列出拿了無障礙、裝置管理員等危險權限的陌生 App，
 * 每個可以「怎麼移除」或「我認得」；讀不到的權限給大字步驟自己看；底部固定 165 反詐騙專線。
 * 結果不存進對話、不送出；回到 App 自動再檢查一次。一般語氣、字大、主要按鈕至少 56px。
 */
export function SecurityCheckCard({ show }: { show: (o: ToastOptions) => void }) {
  const t = useTheme();
  const [report, setReport] = useState<SecurityReport | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const away = useRef(false);

  const load = useCallback(async () => {
    if (!securitySupported()) { setUnsupported(true); return; }
    const [state, known] = await Promise.all([readSecurityState(), loadKnown()]);
    if (!state) { setUnsupported(true); return; }
    setReport(assessSecurity(state, known));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && away.current) { away.current = false; void load(); }
    });
    return () => sub.remove();
  }, [load]);

  const leave = (ok: boolean) => {
    if (ok) away.current = true;
    else show({ message: '打不開這個設定頁，請到手機的「設定」找' });
  };
  const know = async (f: SecurityFinding) => {
    if (!f.app) return;
    const app = f.app;
    await markKnown(app);
    await load();
    show({ message: `已記下認得「${app.label}」，之後不再提醒`, onUndo: () => { void unmarkKnown(app.pkg).then(load); } });
  };

  const box = { backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, padding: t.space[4], gap: t.space[2] } as const;
  const hotline = <BigButton label="撥打 165 反詐騙專線" tone="secondary" onPress={() => void call165()} testID="security-165" />;

  if (unsupported) {
    return (
      <View style={box} testID="security-unsupported">
        <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>這台裝置不支援手機安全檢查</Text>
        <Text style={[t.type.body, { color: t.c.muted }]}>只有 Android 版 App 可以檢查。覺得被詐騙，請撥 165 反詐騙專線。</Text>
        {hotline}
      </View>
    );
  }
  if (!report) return <Text style={[t.type.caption, { color: t.c.muted }]} testID="security-loading">檢查中…</Text>;

  const high = report.findings.some((f) => f.level === 'high');
  const steps = (list: string[]) => list.map((s, i) => <Text key={i} style={[t.type.bodyStrong, { color: t.c.ink }]}>{i + 1}. {s}</Text>);

  return (
    <View style={box} testID="security-check">
      <Text style={[t.type.title, { color: high ? t.c.danger : t.c.ink }]} testID="security-summary">{securitySummary(report)}</Text>
      {report.findings.map((f) => {
        const expanded = open === f.key;
        return (
          <View key={f.key} style={{ borderRadius: t.radius.md, backgroundColor: f.level === 'high' ? t.c.dangerTint : t.c.cautionTint, padding: t.space[3], gap: t.space[1] }} testID={`security-row-${f.key}`}>
            <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'flex-start' }}>
              <View style={{ width: t.size.touch, height: t.size.touch, borderRadius: t.radius.md, backgroundColor: t.c.surface, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={SECURITY_KIND_ICON[f.kind]} size={24} color={f.level === 'high' ? t.c.danger : t.c.cautionStrong} />
              </View>
              <View style={{ flex: 1, gap: t.space[1] }}>
                <Text style={[t.type.sheetTitle, { color: t.c.ink }]}>{f.title}</Text>
                <Text style={[t.type.body, { color: t.c.ink2 }]}>{f.detail}</Text>
              </View>
            </View>
            {expanded ? (
              <View style={{ gap: t.space[1], marginTop: t.space[1] }} testID="security-steps">
                {steps(f.kind === 'developer' ? DEVELOPER_STEPS : removeSteps(f.kind))}
                <BigButton
                  label={f.kind === 'developer' ? '打開開發人員選項' : '打開應用程式資訊'}
                  onPress={() => leave(f.kind === 'developer' ? openSecurityPanel('developer') : openAppInfo(f.app!.pkg))}
                  testID="security-open"
                />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: t.space[2], marginTop: t.space[1] }}>
              <Button label={expanded ? '收起' : f.kind === 'developer' ? '怎麼關' : '怎麼移除'} variant="secondary" onPress={() => setOpen(expanded ? null : f.key)} testID={`security-how-${f.key}`} />
              {f.app ? <Button label="我認得" variant="secondary" onPress={() => void know(f)} testID={`security-know-${f.key}`} /> : null}
            </View>
          </View>
        );
      })}
      {report.clean.length ? (
        <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'center' }} testID="security-clean">
          <Icon name="done" size={20} color={t.c.inventory} />
          <Text style={[t.type.body, { color: t.c.ink2, flex: 1 }]}>沒有陌生 App：{report.clean.join('、')}</Text>
        </View>
      ) : null}
      <Text style={[t.type.bodyStrong, { color: t.c.ink, marginTop: t.space[2] }]}>手機不讓 App 看的，請自己看一下：</Text>
      {report.unread.includes('notification') ? <GuideRow title="通知存取" why="可以讀到 LINE、簡訊的內容" steps={['按「去看看」打開清單', '不認得、又開著的 App 關掉']} onOpen={() => leave(openSecurityPanel('notificationAccess'))} open={open === 'g:notification'} onToggle={() => setOpen(open === 'g:notification' ? null : 'g:notification')} testID="security-guide-notification" /> : null}
      {SECURITY_GUIDES.map((g) => (
        <GuideRow key={g.key} title={g.title} why={g.why} steps={g.steps} onOpen={() => leave(openSecurityPanel(g.key as SecurityGuideKey))} open={open === `g:${g.key}`} onToggle={() => setOpen(open === `g:${g.key}` ? null : `g:${g.key}`)} testID={`security-guide-${g.key}`} />
      ))}
      <Text style={[t.type.caption, { color: t.c.muted }]} testID="security-limit">{SECURITY_LIMIT_NOTE}</Text>
      {hotline}
    </View>
  );
}

function GuideRow({ title, why, steps, onOpen, open, onToggle, testID }: { title: string; why: string; steps: string[]; onOpen: () => void; open: boolean; onToggle: () => void; testID: string }) {
  const t = useTheme();
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: t.c.border, paddingTop: t.space[2], gap: t.space[1] }} testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${title}：${why}`} onPress={onToggle} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: 44 }}>
        <View style={{ flex: 1 }}>
          <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{title}</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>{why}</Text>
        </View>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={20} />
      </Pressable>
      {open ? (
        <View style={{ gap: t.space[1] }}>
          {steps.map((s, i) => <Text key={i} style={[t.type.bodyStrong, { color: t.c.ink }]}>{i + 1}. {s}</Text>)}
          <BigButton label="去看看" onPress={onOpen} testID={`${testID}-open`} />
        </View>
      ) : null}
    </View>
  );
}

