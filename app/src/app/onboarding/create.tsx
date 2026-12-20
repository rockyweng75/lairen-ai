import { isModuleOpen, ITEM_TEMPLATE_GROUPS, ITEM_TEMPLATES, MODULE_REGISTRY, searchItemTemplates, SPACE_TEMPLATES, type ModuleKey } from '@home/shared';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Chip, FormField, Notice, Screen, Toggle } from '../../components';
import { ACCESS_KEY, assistantModeFor, DEFAULT_ACCESS, PENDING_SYNC_KEY, STORAGE_OPTIONS, syncSetupTarget, type AccessChoices } from '../../data/access';
import { persist } from '../../data/persist';
import { permissionsSupported, requestPermission, type PermissionKind } from '../../data/permissions';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { Icon } from '../../components/Icon';

type Step = 'name' | 'modules' | 'access' | 'spaces' | 'items';
const STEP_NO: Record<Step, number> = { name: 1, modules: 2, access: 3, spaces: 4, items: 5 };
const DEFAULT_SPACES = ['客廳', '廚房', '浴室', '主臥室'];
const DEFAULT_ITEMS = ['tissue', 'detergent', 'dish-soap', 'rice', 'eggs', 'milk'];
const PERMISSIONS: Array<{ key: PermissionKind; label: string; desc: string }> = [
  { key: 'camera', label: '相機', desc: '掃發票、商品條碼、拍收據與效期標籤' },
  { key: 'notifications', label: '通知', desc: '快到期、該補貨、該保養時提醒' },
  { key: 'photos', label: '相簿', desc: '從相簿選收據、發票或保固憑證照片（Android 13 以上不需要權限）' },
];

/** 建立路徑：家庭名稱與稱呼 → 選模組 → 資料存取設定 → 選空間 → 選常用物品（可略過）。全部在本機建立。 */
export default function CreateHousehold() {
  const t = useTheme();
  const { createHousehold } = useSession();
  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [modules, setModules] = useState<Set<ModuleKey>>(
    () => new Set(MODULE_REGISTRY.filter((m) => m.defaultEnabled && isModuleOpen(m)).map((m) => m.key)),
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<string[]>(DEFAULT_SPACES);
  const [customSpace, setCustomSpace] = useState('');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(DEFAULT_ITEMS));
  const [query, setQuery] = useState('');
  const [access, setAccess] = useState<AccessChoices>(DEFAULT_ACCESS);
  const [permNote, setPermNote] = useState<string | null>(null);
  const shown = useMemo(() => new Set(searchItemTemplates(query).map((x) => x.key)), [query]);
  const [tplBusy, setTplBusy] = useState(false);
  const [tplError, setTplError] = useState<string | null>(null);

  const toggle = (k: ModuleKey) =>
    setModules((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  // 沒選居家倉管時不問空間與常用物品（共 3 步）
  const withInventory = modules.has('inventory');
  const progress = <Text style={[t.type.label, { color: t.c.muted }]}>步驟 {STEP_NO[step]} / {withInventory ? 5 : 3}</Text>;

  const finish = async (items: string[]) => {
    setTplBusy(true);
    setTplError(null);
    try {
      // 存取設定只存在這台裝置，不寫進變更紀錄
      await persist.write(ACCESS_KEY, access);
      await persist.write('assistant.mode', assistantModeFor(access));
      await persist.write(PENDING_SYNC_KEY, syncSetupTarget(access.storage));
      await createHousehold({ name: name.trim(), displayName: displayName.trim(), modules: [...modules], spaces: withInventory ? spaces : [], items: withInventory ? items : [] });
    } catch (e) {
      await persist.write(PENDING_SYNC_KEY, null).catch(() => 0);
      setTplError(e instanceof Error ? e.message : '建立失敗');
      setTplBusy(false);
    }
  };

  if (step === 'spaces') {
    const all = Array.from(new Set([...SPACE_TEMPLATES, ...spaces]));
    return (
      <Screen title="家裡有哪些空間？" subtitle="至少選一個，之後可以在「位置」加上櫃子、抽屜。" footer={<Button label="下一步" block disabled={!spaces.length} onPress={() => setStep('items')} testID="spaces-next" />}>
        {progress}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {all.map((sp) => (
            <Chip key={sp} label={sp} selected={spaces.includes(sp)} onPress={() => setSpaces((x) => (x.includes(sp) ? x.filter((y) => y !== sp) : [...x, sp]))} testID={`space-${sp}`} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <FormField label="自訂空間" value={customSpace} onChangeText={setCustomSpace} maxLength={20} placeholder="例：車庫" testID="space-custom" />
          </View>
          <Button label="加入" variant="outline" size="md" onPress={() => { const v = customSpace.trim(); if (v && !spaces.includes(v)) setSpaces((x) => [...x, v]); setCustomSpace(''); }} />
        </View>
        {!spaces.length ? <Text style={[t.type.caption, { color: t.c.danger }]}>至少選一個空間</Text> : null}
      </Screen>
    );
  }

  if (step === 'items') {
    const togglePick = (k: string) => setPicked((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
    return (
      <Screen
        title="常用的東西"
        subtitle="先加進來，數量之後再填。食品會自動追蹤效期。"
        footer={
          <>
            <Button label={picked.size ? `加入 ${picked.size} 項並完成` : '完成'} block loading={tplBusy} onPress={() => finish([...picked])} testID="items-next" />
            <Button label="略過" variant="secondary" size="md" block onPress={() => finish([])} testID="items-skip" />
          </>
        }
      >
        {progress}
        {tplError ? <Notice text={tplError} /> : null}
        <FormField label="搜尋" value={query} onChangeText={setQuery} placeholder="例如：洗衣球、咖啡豆" maxLength={20} testID="tpl-search" />
        {!shown.size ? <Text style={[t.type.caption, { color: t.c.muted }]}>找不到「{query.trim()}」，完成後可以在「物品」自己新增。</Text> : null}
        {ITEM_TEMPLATE_GROUPS.map((g) => {
          const list = ITEM_TEMPLATES.filter((x) => x.group === g && shown.has(x.key));
          if (!list.length) return null;
          const all = list.every((x) => picked.has(x.key));
          return (
            <View key={g} style={{ gap: t.space[2] }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={[t.type.label, { color: t.c.ink2 }]}>{g}</Text>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => setPicked((p) => { const n = new Set(p); for (const x of list) (all ? n.delete(x.key) : n.add(x.key)); return n; })}
                  testID={`tpl-group-${g}`}
                  style={{ minHeight: t.size.touch, justifyContent: 'center' }}
                >
                  <Text style={[t.type.control, { color: t.accent }]}>{all ? '取消全選' : '全選'}</Text>
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {list.map((x) => (
                  <Chip key={x.key} label={x.name} selected={picked.has(x.key)} onPress={() => togglePick(x.key)} testID={`tpl-${x.key}`} />
                ))}
              </View>
            </View>
          );
        })}
      </Screen>
    );
  }

  if (step === 'access') {
    const setPerm = async (k: PermissionKind, on: boolean) => {
      setPermNote(null);
      setAccess((a) => ({ ...a, [k]: on }));
      if (!on) return;
      const granted = await requestPermission(k);
      if (!granted) {
        setAccess((a) => ({ ...a, [k]: false }));
        setPermNote('沒有取得權限，用到時會再問你。');
      }
    };
    const row = (label: string, desc: string, control: ReactNode, key: string, first = false) => (
      <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.row, paddingVertical: t.space[2], borderTopWidth: first ? 0 : 1, borderTopColor: t.c.divider }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[t.type.body, { color: t.c.ink }]}>{label}</Text>
          <Text style={[t.type.caption, { color: t.c.muted }]}>{desc}</Text>
        </View>
        {control}
      </View>
    );
    const sw = (value: boolean, onChange: (v: boolean) => void, label: string, testID: string) => (
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={label} testID={testID} />
    );
    return (
      <Screen
        title="資料存取設定"
        subtitle="資料只存在你們家的裝置，不會上傳到我們的伺服器。之後都可以在「家庭與設定」與助手設定修改。"
        footer={<Button label={withInventory ? '下一步' : '完成'} block loading={tplBusy} onPress={() => (withInventory ? setStep('spaces') : finish([]))} testID="access-next" />}
      >
        {progress}
        {tplError ? <Notice text={tplError} /> : null}
        <Text style={[t.type.label, { color: t.c.ink2 }]}>資料存在哪裡</Text>
        <View accessibilityRole="radiogroup" style={{ gap: t.space[2] }}>
          {STORAGE_OPTIONS.map((o) => {
            const on = access.storage === o.value;
            return (
              <Pressable
                key={o.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setAccess((a) => ({ ...a, storage: o.value }))}
                testID={`storage-${o.value}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.row, padding: t.space[3], borderRadius: t.radius.lg, borderWidth: 1, borderColor: on ? t.accent : t.c.border, backgroundColor: on ? t.accentTint : t.c.surface }}
              >
                <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? t.accent : t.c.fieldBorder, alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.accent }} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{o.label}</Text>
                  <Text style={[t.type.caption, { color: t.c.muted }]}>{o.desc}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <Text style={[t.type.label, { color: t.c.ink2 }]}>手機權限（可以先不開，用到時再問）</Text>
        <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, paddingHorizontal: t.space[3] }}>
          {PERMISSIONS.map((p, i) => row(p.label, p.desc, permissionsSupported ? sw(access[p.key], (v) => void setPerm(p.key, v), p.label, `perm-${p.key}`) : null, p.key, i === 0))}
        </View>
        {!permissionsSupported ? <Text style={[t.type.caption, { color: t.c.muted }]} testID="perm-web-note">網頁版不需要先開權限，用到相機或通知時由瀏覽器詢問。</Text> : null}
        {permNote ? <Text style={[t.type.caption, { color: t.c.muted }]}>{permNote}</Text> : null}

        <Text style={[t.type.label, { color: t.c.ink2 }]}>AI 助手</Text>
        <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, paddingHorizontal: t.space[3] }}>
          {row('只在手機上處理', '內建規則與手機上的模型，資料不離開手機', sw(access.aiLocal, (v) => setAccess((a) => ({ ...a, aiLocal: v })), '只在手機上處理', 'ai-local'), 'aiLocal', true)}
          {row('允許使用線上模型', access.aiOnline ? '完成後到助手設定填入自己的 API 金鑰才會開啟' : '關閉；之後可在助手設定填入自己的 API 金鑰再開啟', sw(access.aiOnline, (v) => setAccess((a) => ({ ...a, aiOnline: v })), '允許使用線上模型', 'ai-online'), 'aiOnline')}
        </View>
        <Notice tone="info" text="選了雲端硬碟或自架服務，會在完成設定後帶你連線；現在選「先只存在這支手機」也可以之後再改。" />
      </Screen>
    );
  }

  if (step === 'name') {
    return (
      <Screen
        title="幫你的家取個名字"
        subtitle="家人加入時會看到這個名稱"
        footer={
          <Button
            label="下一步"
            block
            onPress={() => {
              if (!name.trim()) setNameError('請輸入家庭名稱');
              if (!displayName.trim()) setDisplayNameError('請輸入稱呼');
              if (name.trim() && displayName.trim()) setStep('modules');
            }}
            testID="name-next"
          />
        }
      >
        {progress}
        <FormField label="家庭名稱" placeholder="例如：甜蜜的家" value={name} onChangeText={(v) => {
          setName(v);
          setNameError(null);
        }} maxLength={30} error={nameError ?? undefined} testID="household-name" />
        <FormField label="你的稱呼" placeholder="例：爸爸" value={displayName} onChangeText={(v) => { setDisplayName(v); setDisplayNameError(null); }} maxLength={20} error={displayNameError ?? undefined} testID="display-name" />
      </Screen>
    );
  }

  if (step === 'modules') {
    return (
      <Screen
        title="要用哪些功能？"
        subtitle="至少選一個，之後可以在「家庭與設定」隨時開關，停用不會刪資料。"
        footer={<Button label="下一步" block disabled={![...modules].some((k) => MODULE_REGISTRY.some((m) => m.key === k && isModuleOpen(m)))} onPress={() => setStep('access')} testID="create-submit" />}
      >
        {progress}
        {MODULE_REGISTRY.filter((m) => !m.devOnly || isModuleOpen(m)).map((m) => {
          const on = modules.has(m.key);
          const disabled = m.comingSoon;
          return (
            <Pressable
              key={m.key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled }}
              disabled={disabled}
              onPress={() => toggle(m.key)}
              testID={`module-${m.key}`}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: t.size.row, padding: t.space[3],
                borderRadius: t.radius.lg, borderWidth: 1, borderColor: on ? t.accent : t.c.border,
                backgroundColor: on ? t.accentTint : t.c.surface, opacity: m.comingSoon ? 0.45 : 1,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={[t.type.bodyStrong, { color: t.c.ink }]}>{m.name}</Text>
                <Text style={[t.type.caption, { color: t.c.muted }]}>{m.comingSoon ? '即將推出' : on ? '已選擇' : '點一下選擇'}</Text>
              </View>
              <Icon name={on ? 'check' : 'add'} size={20} color={on ? t.accent : t.c.muted} />
            </Pressable>
          );
        })}
      </Screen>
    );
  }

  return null;
}
