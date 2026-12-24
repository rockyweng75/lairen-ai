import { splitLegalBody } from '../src/features/legalBody';
import { legalDoc } from '../src/data/legal';

describe('法律文件頁版面（splitLegalBody）', () => {
  it('拿掉重複的標題與版本行，更新紀錄另外列出（新的在前）', () => {
    const r = splitLegalBody('# 標題\n\n版本 1.2.7・生效日期 2026 年 12 月 18 日\n\n**1.2.0 更新重點**：舊的。\n\n**1.2.7 更新**：新的（見 3.13）。\n\n本文。\n\n## 1. 第一節\n\n內容\n\n### 1.1 小節\n\n## 2. 第二節');
    expect(r.updates).toEqual([{ version: '1.2.7', text: '新的（見 3.13）。' }, { version: '1.2.0', text: '舊的。' }]);
    expect(r.body).not.toMatch(/^# 標題|版本 1\.2\.7・生效日期|更新/m);
    expect(r.body.startsWith('本文。')).toBe(true);
    expect(r.toc).toEqual(['1. 第一節', '2. 第二節']);
  });

  it('更新說明寫成多行時整段收進更新紀錄', () => {
    const r = splitLegalBody('**1.3.0 更新**：第一行，\n接著第二行。\n\n本文。');
    expect(r.updates).toEqual([{ version: '1.3.0', text: '第一行，接著第二行。' }]);
    expect(r.body).toBe('本文。');
  });

  it('隱私權政策：最新更新是目前版本，正文從說明開始、目錄涵蓋所有章節', () => {
    const d = legalDoc('privacy');
    const r = splitLegalBody(d.body);
    expect(r.updates[0].version).toBe(d.version);
    expect(r.body).toMatch(/^本政策說明/);
    expect(r.body).toMatch(/不收集、不上傳個人資料/);
    expect(r.toc.length).toBe((d.body.match(/^## /gm) ?? []).length);
  });

  it('服務條款：正文保留全部條文', () => {
    const r = splitLegalBody(legalDoc('terms').body);
    expect(r.updates.map((u) => u.version)).toEqual(['1.2.1', '1.2.0']);
    expect(r.body).toMatch(/中華民國法律/);
    expect(r.toc[0]).toBe('1. 服務內容');
  });
});
