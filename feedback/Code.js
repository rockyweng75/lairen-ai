/**
 * 來人 AI 回報問題 → GitHub issue（#86）：Google Apps Script 網頁應用程式。
 *
 * 部署步驟見 docs/feedback.md。指令碼屬性（專案設定 → 指令碼屬性）：
 *   GITHUB_TOKEN     必填：fine-grained token，只限這個 repo、只有 Issues: Read and write
 *   GITHUB_REPO      選填：預設 rockyweng75/lairen-ai
 *   DRIVE_FOLDER_ID  選填：截圖存放的雲端硬碟資料夾（不分享；沒設定就不收截圖）；執行 setupScreenshotFolder() 自動建立
 *   FEEDBACK_KEY     選填：App 端 extra.feedbackKey 要相同才收（不是真正的機密，只擋隨手亂送）
 *   DAILY_LIMIT      選填：全部裝置每天合計上限，預設 50
 *
 * 安全：權杖只放在指令碼屬性，不寫進程式碼；收到的內容再跑一次遮罩（規則與 @home/shared feedback.ts 的 scrub 同步，
 * feedback/test 有比對測試）；每個回報 id（client）每天最多 5 次。
 */

var MAX_BODY_BYTES = 20 * 1024;
var MAX_SHOT_BYTES = 1024 * 1024;
var PER_CLIENT_DAILY = 5;
var DEFAULT_DAILY = 50;
var DEFAULT_REPO = 'rockyweng75/lairen-ai';

// ── 遮罩（與 packages/shared/src/security.ts redact、feedback.ts scrub 同步） ──

var REDACT_RULES = [
  { kind: 'privateKey', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { kind: 'invite', re: /homeinv(?:bak)?1:[A-Za-z0-9_\-+/=]+/g },
  { kind: 'token', re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, keep: function (_m, scheme) { return scheme + ' [已遮蔽:token]'; } },
  { kind: 'token', re: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g },
  { kind: 'apiKey', re: /\bsk-[A-Za-z0-9_-]{8,}/g },
  { kind: 'apiKey', re: /\bAIza[0-9A-Za-z_-]{20,}/g },
  { kind: 'token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})/g },
  { kind: 'token', re: /\b(access_token|refresh_token|id_token|client[_-]?secret|token|api[_-]?key|apikey|key|secret|password|pair|code)(["']?\s*[=:]\s*["']?)([^\s"'&,}]{6,})/gi, keep: function (_m, k, sep) { return k + sep + '[已遮蔽:token]'; } },
  { kind: 'token', re: /\b[A-Za-z0-9_-]{40,}={0,2}/g },
  { kind: 'token', re: /(^|[^A-Za-z0-9_-])((?=[A-Za-z0-9_-]{0,38}[A-Z])(?=[A-Za-z0-9_-]{0,38}[a-z])(?=[A-Za-z0-9_-]{0,38}\d)[A-Za-z0-9_-]{20,39})(?![A-Za-z0-9_=-])/g, keep: function (_m, pre) { return pre + '[已遮蔽:token]'; } },
  { kind: 'phone', re: /\b(?:tel|sms):[+\d][\d,;=+-]*(?:\?[^\s"']*)?/gi },
  { kind: 'account', re: /\b(?:https?:\/\/)?(?:wa\.me|t\.me|telegram\.me|m\.me|lin\.ee|line\.me\/(?:R\/)?ti\/p)\/[^\s"'<>)]+/gi },
  { kind: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: 'invoice', re: /\b[A-Z]{2}-?\d{8}\b/g },
  { kind: 'phone', re: /(?:\+886[\s-]?9\d{2}|\b09\d{2})[\s-]?\d{3}[\s-]?\d{3}\b/g },
  { kind: 'phone', re: /(?:\(0\d{1,2}\)\s?|\b0\d{1,2}-)\d{3,4}-?\d{4}\b/g },
  { kind: 'phone', re: /\+886[\s-]?[2-8][\s-]?\d{3,4}[\s-]?\d{4}\b/g },
  { kind: 'phone', re: /\b(?:0[2-8]\d{7,8}|8869\d{8})\b/g },
  { kind: 'amount', re: /(?:NT\$|NTD|\$)\s?\d[\d,]*(?:\.\d+)?/gi },
  { kind: 'amount', re: /\d[\d,]*(?:\.\d+)?\s?(?:元|塊)/g },
];

function redact(s) {
  var out = String(s);
  REDACT_RULES.forEach(function (r) {
    out = out.replace(r.re, function () {
      var args = Array.prototype.slice.call(arguments);
      var groups = args.slice(1, -2);
      return r.keep ? r.keep.apply(null, [args[0]].concat(groups)) : '[已遮蔽:' + r.kind + ']';
    });
  });
  return out;
}

function isPrivateHost(host) {
  var h = String(host).trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  var n = m.slice(1).map(Number);
  if (n.some(function (x) { return x > 255; })) return false;
  return n[0] === 10 || n[0] === 127 || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 192 && n[1] === 168);
}

var URL_RE = /\b(?:https?|wss?|ftp):\/\/(?:[^\s"'<>()[\]]|\[已遮蔽:[a-zA-Z]+\])+/gi;
var UUID_RE = /\b([0-9a-f]{4})[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
var HEXID_RE = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])([0-9a-f]{4})[0-9a-f]{12,35}\b/gi;
var IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
var IPV6_RE = /(^|[^\w:])((?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?|::1)(?![\w:])/gi;
var COORD_RE = /-?\b\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}\b/g;
var PATH_RULES = [
  /\/data\/(?:user\/\d+|data)\/[^\s/"']+/g,
  /\/storage\/emulated\/\d+/g,
  /\/(?:Users|home)\/[^\s/"']+/g,
  /\b[A-Za-z]:\\Users\\[^\s\\"']+/g,
  /file:\/\/\/?/g,
];

/** 網址只留主機（不用 URL 物件：Apps Script 沒有） */
function hostOfUrl(u) {
  var m = /^[a-z]+:\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^:/?#]+)/i.exec(u);
  if (!m) return null;
  return m[1].replace(/^\[|\]$/g, '');
}

function stripUrls(s) {
  return s.replace(URL_RE, function (m) {
    var h = hostOfUrl(m);
    if (!h) return '[網址]';
    return isPrivateHost(h) ? '家用網路' : h.toLowerCase().replace(/\.$/, '');
  });
}

/** 名稱以外的模糊化：網址只留主機 → redact → UUID 截斷 → IP／座標 → 路徑 */
function scrub(input) {
  var s = stripUrls(String(input));
  s = redact(s);
  s = s.replace(UUID_RE, function (_m, a) { return a + '…'; }).replace(HEXID_RE, function (_m, a) { return a + '…'; });
  s = s.replace(IPV4_RE, function (m) {
    return m.split('.').every(function (x) { return Number(x) <= 255; }) ? (isPrivateHost(m) ? '家用網路' : '[IP]') : m;
  });
  s = s.replace(IPV6_RE, function (_m, pre, ip) { return pre + (isPrivateHost(ip) ? '家用網路' : '[IP]'); });
  s = s.replace(COORD_RE, '[座標]');
  PATH_RULES.forEach(function (re) { s = s.replace(re, '~'); });
  return s;
}

// ── 驗證 ──

function utf8Bytes(s) {
  return unescape(encodeURIComponent(s)).length;
}
function base64Bytes(b64) {
  return Math.floor((String(b64).replace(/=+$/, '').length * 3) / 4);
}

/** 回傳問題文字；沒問題回傳 null */
function payloadProblem(p) {
  if (!p || typeof p !== 'object') return '格式不正確';
  if (p.v !== 1) return '格式版本不正確';
  if (typeof p.client !== 'string' || !/^[0-9a-f]{64}$/.test(p.client)) return '回報 id 不正確';
  if (typeof p.title !== 'string' || typeof p.body !== 'string' || typeof p.appVersion !== 'string') return '格式不正確';
  if (!p.body.trim()) return '內容是空的';
  if (utf8Bytes(p.body) > MAX_BODY_BYTES) return '內容超過 20 KB';
  if (utf8Bytes(p.title) > 300) return '標題太長';
  if (utf8Bytes(p.appVersion) > 40) return '版本格式不正確';
  if (p.screenshot != null) {
    var sh = p.screenshot;
    if (typeof sh !== 'object' || (sh.mime !== 'image/jpeg' && sh.mime !== 'image/png') || typeof sh.data !== 'string') return '截圖格式只接受 JPEG 或 PNG';
    if (!/^[A-Za-z0-9+/]+=*$/.test(sh.data)) return '截圖格式不正確';
    if (base64Bytes(sh.data) > MAX_SHOT_BYTES) return '截圖超過 1 MB';
  }
  return null;
}

// ── 限流 ──

function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

/** 每個 client 每天 5 次、全部合計 DAILY_LIMIT 次（CacheService 6 小時過期，所以計數另存 PropertiesService） */
function takeQuota(env, client, now) {
  var props = env.PropertiesService.getScriptProperties();
  var lock = env.LockService ? env.LockService.getScriptLock() : null;
  if (lock) lock.waitLock(10000);
  try {
    var key = 'quota.' + dayKey(now);
    var raw = props.getProperty(key);
    var q = raw ? JSON.parse(raw) : { total: 0, clients: {} };
    var limit = Number(props.getProperty('DAILY_LIMIT')) || DEFAULT_DAILY;
    if (q.total >= limit) return '今天的回報已達上限，請明天再試';
    var c = q.clients[client] || 0;
    if (c >= PER_CLIENT_DAILY) return '這台裝置今天已送出 5 次，請明天再試';
    q.total += 1;
    q.clients[client] = c + 1;
    props.setProperty(key, JSON.stringify(q));
    // 清掉前一天以前的計數
    var keys = props.getKeys ? props.getKeys() : [];
    keys.forEach(function (k) { if (k.indexOf('quota.') === 0 && k !== key) props.deleteProperty(k); });
    return null;
  } finally {
    if (lock) lock.releaseLock();
  }
}

// ── 截圖（存到擁有者的雲端硬碟資料夾，不分享） ──

function saveScreenshot(env, folderId, shot, client, now) {
  var bytes = env.Utilities.base64Decode(shot.data);
  var ext = shot.mime === 'image/png' ? 'png' : 'jpg';
  var name = 'fb-' + new Date(now).toISOString().replace(/[-:]/g, '').slice(0, 15) + '-' + client.slice(0, 8) + '.' + ext;
  var file = env.DriveApp.getFolderById(folderId).createFile(env.Utilities.newBlob(bytes, shot.mime, name));
  // 不呼叫 setSharing：維持「僅限擁有者」
  return { name: name, id: file.getId() };
}

// ── 建 issue ──

function createIssue(env, repo, token, title, body) {
  var res = env.UrlFetchApp.fetch('https://api.github.com/repos/' + repo + '/issues', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    payload: JSON.stringify({ title: title, body: body, labels: ['bug', '待確認'] }),
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('GitHub 回應 ' + code);
  return JSON.parse(res.getContentText()).number;
}

/** 主流程（可在 Node 注入模擬的 Apps Script 服務測試） */
function handle(env, raw, now) {
  var p;
  try { p = JSON.parse(raw); } catch (e) { return { ok: false, error: '格式不正確' }; }
  var problem = payloadProblem(p);
  if (problem) return { ok: false, error: problem };
  var props = env.PropertiesService.getScriptProperties();
  var token = props.getProperty('GITHUB_TOKEN');
  if (!token) return { ok: false, error: '回報服務尚未設定' };
  var key = props.getProperty('FEEDBACK_KEY');
  if (key && p.key !== key) return { ok: false, error: '回報服務拒絕（請更新 App）' };
  var limited = takeQuota(env, p.client, now);
  if (limited) return { ok: false, error: limited, limited: true };

  var repo = props.getProperty('GITHUB_REPO') || DEFAULT_REPO;
  var title = scrub(p.title).slice(0, 120);
  var body = scrub(p.body);
  var shotLine = '';
  if (p.screenshot) {
    var folder = props.getProperty('DRIVE_FOLDER_ID');
    if (folder) {
      try {
        var f = saveScreenshot(env, folder, p.screenshot, p.client, now);
        shotLine = '\n\n已附截圖（僅開發者可見）：`' + f.name + '`';
      } catch (e) {
        shotLine = '\n\n截圖保存失敗，未附上';
      }
    } else {
      shotLine = '\n\n（使用者附了截圖，但回報服務沒有設定截圖資料夾，未保存）';
    }
  }
  var issueBody = body + shotLine + '\n\n---\n_App ' + scrub(p.appVersion) + '・回報 ' + p.client.slice(0, 8) + '・經 Apps Script 送出，已在裝置與伺服器兩端模糊化_';
  try {
    var number = createIssue(env, repo, token, title, issueBody);
    return { ok: true, issue: number };
  } catch (e) {
    return { ok: false, error: '建立回報失敗，請稍後再試' };
  }
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 網頁應用程式入口（App 以 text/plain POST JSON，避免瀏覽器預檢） */
function doPost(e) {
  var env = { PropertiesService: PropertiesService, LockService: LockService, UrlFetchApp: UrlFetchApp, DriveApp: DriveApp, Utilities: Utilities };
  var raw = e && e.postData ? e.postData.contents : '';
  return json(handle(env, raw, Date.now()));
}

/**
 * 部署後在編輯器手動執行一次：建立截圖資料夾（不分享）並把 id 存進 DRIVE_FOLDER_ID。
 * 資料夾由指令碼自己建立，權限只要 drive.file（只能碰這個指令碼建立的檔案）。
 */
function setupScreenshotFolder() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('DRIVE_FOLDER_ID')) return props.getProperty('DRIVE_FOLDER_ID');
  var folder = DriveApp.createFolder('來人 AI 回報截圖（不要分享）');
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  return folder.getId();
}

function doGet() {
  return json({ ok: true, service: 'lairen-feedback' });
}

if (typeof module !== 'undefined') {
  module.exports = { redact: redact, scrub: scrub, stripUrls: stripUrls, payloadProblem: payloadProblem, takeQuota: takeQuota, handle: handle, PER_CLIENT_DAILY: PER_CLIENT_DAILY };
}
