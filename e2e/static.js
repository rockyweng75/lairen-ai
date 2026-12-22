// e2e 用的靜態檔伺服器路徑解析：網址路徑一律限制在 dist 內（CodeQL js/path-injection）
const fs = require('fs');
const path = require('path');

/** 把請求網址轉成 dist 內的檔案；超出 dist、不存在或是資料夾時回 index.html（SPA 路由） */
function distFile(dist, url) {
  const root = path.resolve(dist);
  const index = path.join(root, 'index.html');
  let rel;
  try { rel = decodeURIComponent(String(url || '/').split('?')[0]); } catch { return index; }
  const f = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  if (!f.startsWith(root + path.sep)) return index;
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return index;
  return f;
}

module.exports = { distFile };
