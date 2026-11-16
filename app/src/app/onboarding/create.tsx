import { ITEM_TEMPLATES, MODULE_REGISTRY, SPACE_TEMPLATES, type ModuleKey } from '@home/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Chip, FormField, Notice, Screen } from '../../components';
import { useSession } from '../../data/session';
import { useTheme } from '../../theme';
import { Icon } from '../../components/Icon';

type Step = 'name' | 'modules' | 'spaces' | 'items';
const STEP_NO: Record<Step, number> = { name: 1, modules: 2, spaces: 3, items: 4 };
const DEFAULT_SPACES = ['客廳', '廚房', '浴室', '主臥室'];

/** 建立路徑：家庭名稱與稱呼 → 選模組 → 選空間 → 選常用物品（可略過）。全部在本機建立。 */
export default function CreateHousehold() {
  const t = useTheme();
  const { createHousehold } = useSession();
  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [modules, setModules] = useState<Set<ModuleKey>>(
    () => new Set(MODULE_REGISTRY.filter((m) => m.defaultEnabled && !m.required).map((m) => m.key)),
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<string[]>(DEFAULT_SPACES);
  const [customSpace, setCustomSpace] = useState('');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(['tissue', 'detergent', 'dish-soap', 'rice', 'eggs']));
  const [tplBusy, setTplBusy] = useState(false);
  const [tplError, setTplError] = useState<string | null>(null);

  const toggle = (k: ModuleKey) =>
    setModules((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  const progress = <Text style={[t.type.label, { color: t.c.muted }]}>步驟 {STEP_NO[step]} / 4</Text>;

  const finish = async (items: string[]) => {
    setTplBusy(true);
    setTplError(null);
    try {
      await createHousehold({ name: name.trim(), displayName: displayName.trim(), modules: [...modules], spaces, items });
    } catch (e) {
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
    const groups = ['日用品', '食品', '設備耗材'] as const;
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
        {groups.map((g) => (
          <View key={g} style={{ gap: t.space[2] }}>
            <Text style={[t.type.label, { color: t.c.ink2 }]}>{g}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {ITEM_TEMPLATES.filter((x) => x.group === g).map((x) => (
                <Chip key={x.key} label={x.name} selected={picked.has(x.key)} onPress={() => setPicked((p) => { const n = new Set(p); n.has(x.key) ? n.delete(x.key) : n.add(x.key); return n; })} testID={`tpl-${x.key}`} />
              ))}
            </View>
          </View>
        ))}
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
        <FormField label="家庭名稱" placeholder="例如：翁家" value={name} onChangeText={(v) => {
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
        subtitle="之後可以在「模組」隨時開關，停用不會刪資料。"
        footer={<Button label="下一步" block onPress={() => setStep('spaces')} testID="create-submit" />}
      >
        {progress}
        {MODULE_REGISTRY.map((m) => {
          const on = m.required || modules.has(m.key);
          const disabled = m.required || m.comingSoon;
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
                <Text style={[t.type.caption, { color: t.c.muted }]}>{m.required ? '核心功能，一定會開啟' : m.comingSoon ? '即將推出' : on ? '已選擇' : '點一下選擇'}</Text>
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
