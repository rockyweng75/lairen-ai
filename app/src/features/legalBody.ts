import { stripHtmlComments } from '@home/shared';
/**
 * 法律文件頁的版面整理：文件頁首已經顯示標題與版本，本文裡重複的「# 標題」「版本…生效日期」拿掉；
 * 開頭的「**1.2.7 更新**：…」段落收進更新紀錄（最新一筆另外顯示）；「## 」章節做成目錄。
 */
export interface LegalUpdate { version: string; text: string }
export interface LegalBody { body: string; updates: LegalUpdate[]; toc: string[] }

const UPDATE = /^\*\*(\d+\.\d+\.\d+)\s*更新(?:重點)?\*\*[：:]\s*(.*)$/;

export function splitLegalBody(src: string): LegalBody {
  const updates: LegalUpdate[] = [];
  const out: string[] = [];
  let seenTitle = false;
  /** 更新說明寫成多行時，緊接的續行併進同一筆 */
  let inUpdate = false;
  // HTML 註解是擁有者待辦，畫面不顯示
  for (const line of stripHtmlComments(src.replace(/\r\n/g, '\n')).split('\n')) {
    const s = line.trim();
    if (inUpdate && s && !/^(#|[-*]\s|>|\||\*\*\d)/.test(s)) { updates[updates.length - 1].text += s; continue; }
    inUpdate = false;
    if (!seenTitle && /^#\s+/.test(s)) { seenTitle = true; continue; }
    if (/^版本\s*\d+\.\d+\.\d+・生效日期/.test(s)) continue;
    const u = UPDATE.exec(s);
    if (u) { updates.push({ version: u[1], text: u[2] }); inUpdate = true; continue; }
    out.push(line);
  }
  // 版本新的在前
  updates.sort((a, b) => cmpVersion(b.version, a.version));
  const body = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const toc = body.split('\n').map((l) => /^##\s+(.+)$/.exec(l.trim())?.[1]).filter((x): x is string => !!x);
  return { body, updates, toc };
}

function cmpVersion(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
