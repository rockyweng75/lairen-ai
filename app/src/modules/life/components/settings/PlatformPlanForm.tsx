import { ACCESS_MODE_LABEL, accessModeOf, accessModesFor, entitlementCovers, PAID_PLATFORMS, todayTaipei, usageCost, type AccessMode, type LifeSettings, type PaidPlatform } from '@home/shared';
import { useState, type ReactNode } from 'react';
import { Text } from 'react-native';
import { Button, FormField, Notice, SegmentedControl, useToast } from '../../../../components';
import { clearEntitlement, redeemUnlockCode, restoreEntitlement, subscriptionUrl } from '../../../../data/entitlement';
import { emitLifeChange } from '../../data';
import { useTheme } from '../../../../theme';
import type { LifeData } from '../useLife';

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1);

/**
 * 付費開放資料平台的共同設定（每個付費平台都一樣），由使用者選擇：
 * 0. 免費方案（平台有免費方案時，例：Open-Meteo 非商業）
 * 1. 自己的金鑰：顯示該平台的金鑰表單（children）
 * 2. 訂閱線上平台：解鎖狀態與到期日、輸入解鎖碼、購買（集資達標後開放，見未來計畫「代理資料伺服器」）、本月用量估算、移除解鎖
 */
export function PlatformPlanForm({ platform, life, settings, onSaveSettings, children }: {
  platform: PaidPlatform; life: LifeData; settings: LifeSettings; onSaveSettings: (s: LifeSettings) => Promise<void>; children: ReactNode;
}) {
  const t = useTheme();
  const toast = useToast();
  const info = PAID_PLATFORMS[platform];
  const mode = accessModeOf(settings, platform);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const today = todayTaipei();
  const ent = life.entitlement;
  const active = entitlementCovers(ent, today, platform);
  const features = active && ent ? (ent.platforms[platform] ?? []) : [];
  const usage = life.subscriptionUsage?.[platform];
  const month = usage?.month === today.slice(0, 7) ? usage : null;

  const setMode = (m: AccessMode) => { setMsg(null); void onSaveSettings({ ...settings, accessModes: { ...(settings.accessModes ?? {}), [platform]: m } }); };

  const redeem = async () => {
    if (!code.trim()) { setMsg('請貼上解鎖碼'); return; }
    setBusy(true);
    const r = await redeemUnlockCode(code, today);
    setBusy(false);
    if (!r.ok) { setMsg(r.message); return; }
    if (!entitlementCovers(r.entitlement, today, platform)) setMsg(`這組解鎖碼不含「${info.name}」`);
    else setMsg(null);
    setCode('');
    emitLifeChange();
    toast.show({ message: '已解鎖訂閱' });
  };

  const removeUnlock = async () => {
    if (!ent) return;
    const prev = ent;
    await clearEntitlement();
    emitLifeChange();
    toast.show({ message: '已移除解鎖', onUndo: async () => { await restoreEntitlement(prev); emitLifeChange(); } });
  };

  return (
    <>
      <Text style={[t.type.caption, { color: t.c.muted }]}>
        {info.freeTier ? `${info.provider}有免費方案，也有付費方案。` : `${info.provider}會依用量收費。`}可以{info.freeTier ? '用免費方案、' : ''}用自己的金鑰，或訂閱線上平台、不用自己申請。
      </Text>
      <SegmentedControl value={mode} options={accessModesFor(platform).map((m) => ({ value: m, label: ACCESS_MODE_LABEL[m] }))} onChange={setMode} testID={`plan-mode-${platform}`} />

      {mode === 'free' ? (
        <Text style={[t.type.body, { color: t.c.ink2 }]} testID={`plan-free-${platform}`}>{info.freeTier?.note}</Text>
      ) : mode === 'byok' ? children : (
        <>
          {active && ent ? (
            <Notice tone="info" testID={`plan-active-${platform}`}
              text={`已訂閱：${features.map((f) => info.features[f] ?? f).join('、')}・${ent.exp ? `到 ${ent.exp.replace(/-/g, '/')}` : '不限期'}`} />
          ) : (
            <Text style={[t.type.body, { color: t.c.ink2 }]} testID={`plan-locked-${platform}`}>{ent?.exp && ent.exp < today ? '訂閱已過期，請重新解鎖。' : '尚未訂閱。'}</Text>
          )}
          {active && !subscriptionUrl() ? <Notice tone="info" text="訂閱平台尚未開通，開通後會自動使用；在那之前可以先切回自己的金鑰。" testID={`plan-pending-${platform}`} /> : null}
          {!active ? (
            <>
              <FormField label="解鎖碼" value={code} onChangeText={setCode} placeholder="TDX1-…" autoCapitalize="none" autoCorrect={false} multiline testID="plan-code" />
              <Button label="解鎖" size="md" block loading={busy} onPress={() => void redeem()} testID="plan-redeem" />
              <Button label="購買訂閱（集資達標後開放）" size="md" variant="outline" block disabled testID="plan-buy" />
            </>
          ) : null}
          <Text style={[t.type.caption, { color: t.c.muted }]} testID={`plan-usage-${platform}`}>
            本月訂閱用量：{month?.calls ?? 0} 次・{mb(month?.bytes ?? 0)} MB
            {info.cost
              ? `・約 ${(usageCost(platform, month) ?? 0).toFixed(2)} ${info.cost.unit}（${info.cost.callsPerUnit.toLocaleString('en-US')} 次或 ${Math.round(info.cost.bytesPerUnit / 1024 / 1024)} MB 為 1 ${info.cost.unit}，取大者；實際以平台計費為準）`
              : `（${info.costNote ?? '依平台方案計費'}）`}
          </Text>
          {ent ? <Button label="移除解鎖" size="sm" variant="danger-outline" onPress={() => void removeUnlock()} testID="plan-remove" /> : null}
        </>
      )}
      {msg ? <Notice text={msg} tone="danger" testID="plan-msg" /> : null}
    </>
  );
}
