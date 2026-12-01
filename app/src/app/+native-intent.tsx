const COMMANDS = new Set(['ask', 'record', 'add-shopping', 'search', 'open', 'life']);

/**
 * 系統開啟的連結（lairen://…）：
 * - 分享進來（dataUrl=）不是畫面路徑，交給 ShareIn 處理後停在首頁
 * - ＃110 連結指令（ask、record、add-shopping、search、open/…、life/…）交給 /ask?link=… 解析與驗證，開「來人」面板
 *   （桌面小工具的 /ask?action=… 與一般畫面路徑照舊）
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes('dataUrl=')) return '/home';
    const p = path.replace(/^[a-z][a-z0-9+.-]*:\/\/\/?/i, '/').replace(/^\/*/, '/');
    const [seg0, seg1] = p.slice(1).split(/[/?#]/);
    if (seg0 === 'ask' && /^\/ask\?action=[a-z]+$/.test(p)) return p;
    if (seg0 === 'life' && !seg1) return p;
    if (COMMANDS.has(seg0)) {
      // 解析失敗也交給 /ask 顯示「已拒絕」（不帶內容）
      return `/ask?link=${encodeURIComponent(p.slice(0, 1024))}`;
    }
    return p;
  } catch {
    return '/home';
  }
}
