import { APP_NAME, code39Svg, isCode39Encodable } from '@home/shared';
import { FlexWidget, ListWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { carrierLink, deepLink, LOCKED_WIDGET_TEXT, WIDGET_LINKS, type WidgetCarrier, type WidgetData, type WidgetShoppingRow } from '../data/widgets';
import { BARCODE_COLORS, widgetRadius as R, widgetSpace as S, widgetType as T, type WidgetPalette } from './theme';

/**
 * 五個 Android 桌面小工具的畫面（react-native-android-widget）。
 * 只在 Android 載入；資料由 data/widgets.ts 的純函式組裝，這裡只負責排版。
 * 桌面不顯示金額與個人帳。
 */

const open = (path: string) => ({ clickAction: 'OPEN_URI' as const, clickActionData: { uri: deepLink(path) } });

function Txt({ text, size, color, bold, lines = 1, align }: { text: string; size: number; color: `#${string}`; bold?: boolean; lines?: number; align?: 'left' | 'center' | 'right' }) {
  return <TextWidget text={text} maxLines={lines} truncate="END" style={{ fontSize: size, color, fontWeight: bold ? '700' : '400', textAlign: align }} />;
}

function Root({ p, children, center, label }: { p: WidgetPalette; children: unknown; center?: boolean; label?: string }) {
  return (
    <FlexWidget
      accessibilityLabel={label}
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[3], flexDirection: 'column', flexGap: S[2], ...(center ? { alignItems: 'center', justifyContent: 'center' } : {}) }}
    >
      {children}
    </FlexWidget>
  );
}

/** 沒有建立家庭（或已被移出）：引導開 App */
export function NoHousehold({ p }: { p: WidgetPalette }) {
  return (
    <FlexWidget {...open(WIDGET_LINKS.onboarding)} style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[3], alignItems: 'center', justifyContent: 'center' }}>
      <Txt text="開啟 App 建立你的家" size={T.title} color={p.accent} bold align="center" lines={2} />
    </FlexWidget>
  );
}

/** 繪製失敗：顯示原因（方便回報），點一下開 App */
export function WidgetError({ p, message }: { p: WidgetPalette; message: string }) {
  return (
    <FlexWidget {...open('/')} style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[3], alignItems: 'center', justifyContent: 'center', flexDirection: 'column', flexGap: S[1] }}>
      <Txt text="小工具暫時無法顯示" size={T.label} color={p.warning} bold align="center" />
      <Txt text={message} size={T.micro} color={p.muted} align="center" lines={3} />
    </FlexWidget>
  );
}

/** #94：倉管上鎖時，今日摘要、採購清單、賣場模式只顯示「已上鎖・點開解鎖」（不帶數字與名稱） */
export function LockedWidget({ p }: { p: WidgetPalette }) {
  return (
    <FlexWidget {...open(WIDGET_LINKS.unlock)} accessibilityLabel="已上鎖，點開解鎖" style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[3], alignItems: 'center', justifyContent: 'center' }}>
      <Txt text={LOCKED_WIDGET_TEXT} size={T.title} color={p.accent} bold align="center" lines={2} />
    </FlexWidget>
  );
}

// ── 1. 今日摘要＋快速動作（4×2） ──
export function TodayWidget({ data, p }: { data: WidgetData; p: WidgetPalette }) {
  const s = data.summary;
  const tiles: Array<{ label: string; n: number; warn: boolean; to: string }> = [
    { label: '快到期', n: s.expiring, warn: s.expiring > 0, to: WIDGET_LINKS.due },
    { label: '該補貨', n: s.restock, warn: s.restock > 0, to: WIDGET_LINKS.restock },
    { label: '待買', n: s.toBuy, warn: false, to: WIDGET_LINKS.shopping },
    { label: '該保養', n: s.maintenance, warn: false, to: WIDGET_LINKS.maintenance },
  ];
  const actions: Array<{ label: string; to: string }> = [
    { label: '掃描', to: WIDGET_LINKS.scan },
    { label: '拍照問助手', to: WIDGET_LINKS.askPhoto },
    { label: '用完了', to: WIDGET_LINKS.usedUp },
    data.hasVehicle ? { label: '記里程', to: WIDGET_LINKS.odometer } : { label: '記一筆', to: WIDGET_LINKS.record },
  ];
  return (
    <Root p={p} label={`${APP_NAME}今日摘要`}>
      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', flex: 1, flexGap: S[2] }}>
        {tiles.map((x) => (
          <FlexWidget key={x.label} {...open(x.to)} accessibilityLabel={`${x.label} ${x.n} 項`}
            style={{ flex: 1, height: 'match_parent', borderRadius: R.lg, backgroundColor: x.warn ? p.warningTint : p.subtle, alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
            <Txt text={String(x.n)} size={T.number} color={x.warn ? p.warning : p.ink} bold />
            <Txt text={x.label} size={T.caption} color={x.warn ? p.warning : p.muted} />
          </FlexWidget>
        ))}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', flexGap: S[2] }}>
        {actions.map((a) => (
          <FlexWidget key={a.label} {...open(a.to)} accessibilityLabel={a.label}
            style={{ flex: 1, height: 40, borderRadius: R.md, backgroundColor: p.accentTint, alignItems: 'center', justifyContent: 'center' }}>
            <Txt text={a.label} size={T.caption} color={p.accentStrong} bold />
          </FlexWidget>
        ))}
      </FlexWidget>
    </Root>
  );
}

// ── 採購清單（2 與 3 共用） ──
/** 勾選圖示（線條，lucide check 路徑）；顏色來自 tokens */
const checkIcon = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;

function ShoppingRowView({ r, p }: { r: WidgetShoppingRow; p: WidgetPalette }) {
  return (
    <FlexWidget clickAction="TOGGLE" clickActionData={{ id: r.id }} accessibilityLabel={`${r.checked ? '取消勾選' : '勾選'} ${r.name}`}
      style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', paddingVertical: S[2], flexGap: S[2] }}>
      <FlexWidget style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: r.checked ? p.accent : p.border, backgroundColor: r.checked ? p.accent : p.bg, alignItems: 'center', justifyContent: 'center' }}>
        {r.checked ? <SvgWidget svg={checkIcon(p.onAccent)} style={{ width: 14, height: 14 }} /> : null}
      </FlexWidget>
      <FlexWidget style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexGap: S[1] }}>
        <Txt text={r.name} size={T.body} color={r.checked ? p.muted : p.ink} />
        <Txt text={r.quantityText} size={T.caption} color={p.muted} />
      </FlexWidget>
      {r.runningOut ? (
        <FlexWidget style={{ backgroundColor: p.warningTint, borderRadius: R.pill, paddingHorizontal: S[2], paddingVertical: 2 }}>
          <Txt text="快用完" size={T.micro} color={p.warning} bold />
        </FlexWidget>
      ) : null}
    </FlexWidget>
  );
}

function ShoppingList({ data, p }: { data: WidgetData; p: WidgetPalette }) {
  if (!data.shopping.length) {
    return (
      <FlexWidget {...open(WIDGET_LINKS.shopping)} style={{ flex: 1, width: 'match_parent', alignItems: 'center', justifyContent: 'center' }}>
        <Txt text="清單都買齊了" size={T.body} color={p.muted} />
      </FlexWidget>
    );
  }
  return (
    <ListWidget style={{ width: 'match_parent', height: 'match_parent' }}>
      {data.shopping.map((r) => <ShoppingRowView key={r.id} r={r} p={p} />)}
    </ListWidget>
  );
}

function ShoppingHeader({ data, p }: { data: WidgetData; p: WidgetPalette }) {
  return (
    <FlexWidget {...open(WIDGET_LINKS.shopping)} style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
      <Txt text="採購清單" size={T.title} color={p.ink} bold />
      <Txt text={data.shopping.length ? `・${data.shopping.length} 項待買` : ''} size={T.label} color={p.muted} />
    </FlexWidget>
  );
}

// ── 2. 採購清單（4×3，可捲動） ──
export function ShoppingWidget({ data, p }: { data: WidgetData; p: WidgetPalette }) {
  return (
    <Root p={p} label="採購清單">
      <ShoppingHeader data={data} p={p} />
      <FlexWidget style={{ flex: 1, width: 'match_parent' }}>
        <ShoppingList data={data} p={p} />
      </FlexWidget>
      <FlexWidget {...open(WIDGET_LINKS.addShopping)} accessibilityLabel="加入採購項目"
        style={{ width: 'match_parent', height: 40, borderRadius: R.md, backgroundColor: p.accentTint, alignItems: 'center', justifyContent: 'center' }}>
        <Txt text="＋ 加入項目" size={T.label} color={p.accentStrong} bold />
      </FlexWidget>
    </Root>
  );
}

// ── 載具條碼 ──
function Barcode({ c, height }: { c: WidgetCarrier; height: number }) {
  if (!isCode39Encodable(c.code)) return null;
  const svg = code39Svg(c.code, { height: 60, unit: 2, ...BARCODE_COLORS });
  return (
    <FlexWidget {...open(carrierLink(c.memberId))} accessibilityLabel={`${c.name}的手機條碼，點一下全螢幕顯示`}
      style={{ width: 'match_parent', backgroundColor: BARCODE_COLORS.light, borderRadius: R.sm, paddingVertical: S[1], flexDirection: 'column', alignItems: 'center' }}>
      <SvgWidget svg={svg} style={{ width: 'match_parent', height }} />
      <TextWidget text={c.code} style={{ fontSize: T.code, color: BARCODE_COLORS.dark, fontFamily: 'monospace', letterSpacing: 0.2 }} />
    </FlexWidget>
  );
}

function CarrierSetup({ p }: { p: WidgetPalette }) {
  return (
    <FlexWidget {...open(WIDGET_LINKS.carrierSetup)} style={{ flex: 1, width: 'match_parent', borderRadius: R.md, backgroundColor: p.subtle, alignItems: 'center', justifyContent: 'center' }}>
      <Txt text="設定手機條碼載具" size={T.body} color={p.accent} bold />
    </FlexWidget>
  );
}

// ── 3. 賣場模式（4×4） ──
export function MarketWidget({ data, p, carrier }: { data: WidgetData; p: WidgetPalette; carrier: WidgetCarrier | null }) {
  return (
    <Root p={p} label="賣場模式">
      <ShoppingHeader data={data} p={p} />
      <FlexWidget style={{ flex: 1, width: 'match_parent' }}>
        <ShoppingList data={data} p={p} />
      </FlexWidget>
      {data.checkedCount ? (
        <FlexWidget {...open(WIDGET_LINKS.checkout)} accessibilityLabel={`完成採購，已勾 ${data.checkedCount} 項`}
          style={{ width: 'match_parent', height: 40, borderRadius: R.md, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Txt text={`完成採購（已勾 ${data.checkedCount} 項）`} size={T.label} color={p.onAccent} bold />
        </FlexWidget>
      ) : null}
      {carrier ? (
        <FlexWidget style={{ width: 'match_parent', flexDirection: 'column', flexGap: S[1] }}>
          <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
            <FlexWidget style={{ flex: 1 }}>
              <Txt text={`${carrier.name}的手機條碼`} size={T.label} color={p.ink2} />
            </FlexWidget>
            {data.carriers.length > 1 ? (
              <FlexWidget clickAction="NEXT_CARRIER" accessibilityLabel="切換成員" style={{ paddingHorizontal: S[2], paddingVertical: S[1], borderRadius: R.pill, backgroundColor: p.accentTint }}>
                <Txt text="切換成員" size={T.caption} color={p.accentStrong} bold />
              </FlexWidget>
            ) : null}
          </FlexWidget>
          <Barcode c={carrier} height={56} />
        </FlexWidget>
      ) : (
        <FlexWidget style={{ width: 'match_parent', height: 56 }}><CarrierSetup p={p} /></FlexWidget>
      )}
    </Root>
  );
}

// ── 4. 載具條碼（4×1） ──
export function CarrierWidget({ p, carrier }: { p: WidgetPalette; carrier: WidgetCarrier | null }) {
  if (!carrier) {
    return (
      <FlexWidget style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[2] }}>
        <CarrierSetup p={p} />
      </FlexWidget>
    );
  }
  return (
    <FlexWidget style={{ height: 'match_parent', width: 'match_parent', backgroundColor: BARCODE_COLORS.light, borderRadius: R['2xl'], paddingHorizontal: S[3], justifyContent: 'center' }}>
      <Barcode c={carrier} height={30} />
    </FlexWidget>
  );
}

// ── 5. 掃描捷徑（1×1） ──
/** 掃描圖示（線條，lucide scan-line 路徑）；顏色來自 tokens */
const scanIcon = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>`;

export function ScanWidget({ p }: { p: WidgetPalette }) {
  return (
    <FlexWidget {...open(WIDGET_LINKS.scan)} accessibilityLabel="掃描條碼或發票"
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.accent, borderRadius: R['2xl'], alignItems: 'center', justifyContent: 'center', flexDirection: 'column', flexGap: 2 }}>
      <SvgWidget svg={scanIcon(p.onAccent)} style={{ width: 28, height: 28 }} />
      <Txt text="掃描" size={T.caption} color={p.onAccent} bold />
    </FlexWidget>
  );
}

// ── 6. 寵物狀態（2×2，issue 210）：寵物圖、名字、一句狀態；點開寵物頁 ──
export function PetWidget({ data, p }: { data: WidgetData; p: WidgetPalette }) {
  const pet = data.pet ?? { kind: 'off' as const, name: '', text: '寵物模組未啟用', svg: '' };
  const to = pet.kind === 'locked' ? WIDGET_LINKS.unlock : WIDGET_LINKS.pet;
  return (
    <FlexWidget {...open(to)} accessibilityLabel={pet.name ? `${pet.name}，${pet.text}` : pet.text}
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: R['2xl'], padding: S[2], alignItems: 'center', justifyContent: 'center', flexDirection: 'column', flexGap: 2 }}>
      {pet.svg ? <SvgWidget svg={pet.svg} style={{ width: 84, height: 78 }} /> : null}
      {pet.name ? <Txt text={pet.name} size={T.title} color={p.ink} bold align="center" /> : null}
      <Txt text={pet.text} size={T.caption} color={pet.kind === 'alive' ? p.ink2 : p.accent} align="center" lines={2} />
    </FlexWidget>
  );
}
