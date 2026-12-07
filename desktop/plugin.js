import { host, atom, useValue, gatewayActivationEpoch, captureGatewayFileDownload, ROUTES_AREA, SIDEBAR_NAV_AREA, Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@hermes/plugin-sdk';
import { useState, useEffect, useRef } from 'react';
import { jsx, jsxs } from 'react/jsx-runtime';
const h = (type, props, key) => (Array.isArray(props?.children) ? jsxs : jsx)(type, props, key);

// Keep both locale bundles inline: Hermes stages this ESM file on its own.
const STRINGS = {
  mail: ["Mail", "邮件"],
  inbox: ["Inbox", "收件箱"],
  unread: ["Unread", "未读"],
  starred: ["Starred", "星标"],
  read: ["Read", "已读"],
  body: ["Message body", "邮件正文"],
  isolatedBody: ["Message body (isolated)", "邮件正文（隔离）"],
  renderingBody: ["Rendering message…", "正在显示正文…"],
  emptyBody: ["(Empty message)", "（空正文）"],
  listFailed: ["Could not load the message list", "列表加载失败"],
  searchFailed: ["Server search failed (no local fallback)", "服务器搜索失败（未退回本地搜索）"],
  moreFailed: ["Could not load more messages", "继续加载失败"],
  accountFailed: ["Could not load the account", "账号读取失败"],
  missingResult: ["The server did not return a result for this message.", "服务器未返回该邮件结果"],
  bodyMismatch: ["The message ID did not match. Reopen Mail to refresh.", "邮件标识不匹配，请重新进入邮件页面刷新"],
  bodyFailed: ["Could not load the message body", "正文读取失败"],
  downloadFailed: ["Could not download the attachment", "附件下载失败"],
  switchFailed: ["Account switch was not confirmed. Select it again or reopen Mail", "账号切换未确认，请重新选择账号或重新进入邮件页面"],
  accountRequired: ["Enter a 163 / 126 email address and client authorization code.", "请填写 163 / 126 邮箱地址和客户端授权码"],
  accountAdded: ["Account added. Select it from the account menu to switch and refresh.", "账号已添加，从当前账号菜单选择后即可切换并刷新"],
  accountSaved: ["Account saved. Reopen Mail to fetch messages.", "账号已保存，重新进入邮件页面将自动收取邮件"],
  saveFailed: ["Could not save the account. Re-enter the authorization code", "账号保存失败，请重新填写授权码"],
  externalUnsupported: ["The system browser is unavailable here. Try again in the desktop app.", "无法打开外部链接：当前环境不支持系统浏览器，请在桌面端重试。"],
  externalFailed: ["Could not open the external link. Check your default browser.", "无法打开外部链接：请检查系统默认浏览器。"],
  settingsDialog: ["Account settings dialog", "账号设置弹窗"],
  settingsForm: ["Account settings form", "账号设置表单"],
  settingsTitle: ["Account settings · 163 / 126", "账号设置 · 163 / 126"],
  settingsDescription: ["Manage saved accounts or enter an email address and client authorization code to add one.", "管理已添加账号，或填写邮箱地址和客户端授权码添加账号。"],
  addedAccounts: ["Saved accounts", "已添加账号"],
  viewAccount: ["View saved account {0}", "查看已添加账号 {0}"],
  current: [" · Current", " · 当前"],
  noAccounts: ["No accounts added", "尚未添加账号"],
  addAccount: ["Add account", "添加账号"],
  emailAddress: ["Email address", "邮箱地址"],
  authorizationField: ["Client authorization code (not your webmail password)", "客户端授权码（非网页登录密码）"],
  authorizationCode: ["Email authorization code", "邮箱授权码"],
  saveAccount: ["Save account", "保存账号"],
  saving: ["Saving…", "保存中…"],
  privacyNotice: ["Add multiple 163 / 126 accounts. Select an account from the menu to switch and refresh. Windows DPAPI encrypts authorization codes. Mail is cached separately per account, without encryption. Attachments are saved only when you click to download.", "支持多个 163 / 126 账号；添加只保存，从当前账号菜单选择后切换并刷新。授权码由 Windows DPAPI 加密；邮件缓存未加密，按账号隔离保留。附件仅点击下载后另存。"],
  closeSettings: ["Close settings", "关闭设置"],
  accountMenu: ["Account list", "账号列表"],
  switchTo: ["Switch to {0}", "切换到 {0}"],
  noAccountsHelp: ["No accounts added. Open Account settings to add one.", "尚未添加账号，请打开账号设置"],
  mailbox: ["Mailbox", "邮箱"],
  switchAccount: ["Switch account", "切换账号"],
  switching: ["Switching…", "正在切换…"],
  noAccountConfigured: ["No account configured", "尚未配置账号"],
  chooseAccount: ["Choose a saved account", "选择已添加账号"],
  accountSettings: ["Account settings", "账号设置"],
  searchLabel: ["Search by sender or subject", "搜索发件人或标题"],
  searchPlaceholder: ["Search the server inbox by sender or subject", "搜索整个服务器收件箱：发件人 / 标题"],
  search: ["Search", "搜索"],
  clearSearch: ["Clear search", "清空搜索"],
  scrollRegion: ["Message list scroll area", "邮件列表滚动区"],
  messageList: ["Message list", "邮件列表"],
  selectAll: ["Select all loaded messages", "全选已加载邮件"],
  starColumn: ["Starred column", "星标列"],
  sender: ["Sender", "发件人"],
  subject: ["Subject", "标题"],
  date: ["Date", "日期"],
  openMessage: ["Open {0}", "打开 {0}"],
  selectMessage: ["Select {0}", "选择 {0}"],
  starMessage: ["Star {0}", "星标 {0}"],
  unstar: ["Remove star", "取消星标"],
  star: ["Add star", "加星标"],
  noSubject: ["(No subject)", "（无标题）"],
  retryMore: ["Retry loading", "重试加载"],
  loading: ["Loading…", "正在加载…"],
  retryRemaining: ["Retry to load the remaining messages.", "请重试继续加载剩余邮件。"],
  noMail: ["No messages. Change the filter or search, or reopen Mail to refresh.", "没有邮件。可更改筛选 / 搜索，或重新进入邮件页面刷新。"],
  setupFirst: ["Add a 163 / 126 account in Account settings, then reopen Mail to fetch messages.", "请先在账号设置中配置 163 / 126 邮箱，重新进入邮件页面将自动收信。"],
  success: ["Succeeded", "成功"],
  failedResult: ["Failed: {0}", "失败：{0}"],
  messageDetails: ["Message details", "邮件详情"],
  resizeDetails: ["Resize message details", "调整详情宽度"],
  resizeTip: ["Drag or use the left and right arrow keys to resize", "拖动调整详情宽度，也可使用左右方向键"],
  closeDetails: ["Close details", "关闭详情"],
  avatarFallback: ["M", "邮"],
  recipient: ["To: {0}", "收件人：{0}"],
  recipientUnknown: ["(Not provided)", "（邮件未提供）"],
  currentAccount: ["Current account {0} · {1}", "当前账号 {0} · {1}"],
  markUnreadDetails: ["Mark this message as unread", "详情标为未读"],
  markUnread: ["Mark as unread", "标为未读"],
  sandboxNotice: ["External resources and automatic navigation are blocked. Links and attachments open only when you click them.", "已阻止外部资源与主动导航。外链和附件仅由您点击打开 / 下载。"],
  bodyContent: ["Message content", "正文内容"],
  retryBody: ["Retry loading message", "重试正文"],
  loadingBody: ["Loading message body…", "正在加载正文…"],
  renderFailed: ["Could not display the message. Try again.", "正文显示失败，请重试"],
  readSyncFailed: ["Message displayed, but read status could not be synced.", "正文已显示，但已读同步失败。"],
  retryReadSync: ["Retry syncing read status", "重试已读同步"],
  waitingReadSync: ["Will sync read status after the list loads…", "列表加载完成后同步已读…"],
  syncingRead: ["Syncing read status…", "正在同步已读…"],
  openLink: ["Open external link {0}", "打开外部链接 {0}"],
  attachments: ["Attachments", "附件"],
  downloadAttachment: ["Download attachment {0}", "下载附件 {0}"],
  downloading: ["Downloading…", "正在下载…"],
  footer: ["Fetches mail on entry · Read and star flags sync to the mail server · Bold means unread · Last refreshed: {0}", "进入邮件时自动收信 · 已读和星标立即同步 · 加粗为未读 · 上次刷新：{0}"],
  notRefreshed: ["Not yet", "尚未刷新"],
  language: ["Language", "界面语言"],
  errorFallback: ["Operation failed. Check your connection, authorization code, and IMAP settings, then try again.", "操作失败，请检查网络、邮箱授权码和客户端服务后重试"],
  resultFallback: ["The server did not confirm the change.", "服务器未确认状态"],
};
const EN_ERRORS = {
  ACCOUNT_EXISTS: "This account is already saved. Select it from the account list.",
  ACCOUNT_NOT_FOUND: "Account not found. Reopen the account list.",
  ACCOUNT_REQUIRED: "Save an email address and client authorization code in Account settings first.",
  ACCOUNT_SCOPE_REQUIRED: "Reopen Mail to select an account.",
  ATTACHMENT_NOT_FOUND: "This attachment is no longer available.",
  AUTH_FAILED: "Check the authorization code, IMAP access, and client authorization.",
  CACHE_ERROR: "The mail cache is unavailable. Check disk space and folder permissions.",
  CREDENTIALS_UNAVAILABLE: "Secure storage is unavailable. Check Windows permissions; no authorization code will be stored in plain text.",
  DOWNLOAD_FAILED: "Could not write the temporary download file. Check folder permissions.",
  IMAP_FAILED: "The mail server rejected the request. Check IMAP and account permissions.",
  INVALID_ACCOUNT: "Enter a supported 163 / 126 email address and a valid client authorization code.",
  INVALID_ACCOUNT_ID: "Invalid account ID. Select the account again.",
  INVALID_ATTACHMENT: "Invalid attachment ID.",
  INVALID_FLAG: "Only read and starred flags are supported.",
  INVALID_FLAGS: "Select 1–100 messages and change only read or starred status.",
  INVALID_ID: "Invalid message ID. Reopen Mail to refresh.",
  INVALID_PAGE: "Invalid mailbox view or page.",
  INVALID_QUERY: "Enter a search term of up to 500 characters without control characters.",
  INVALID_REQUEST: "The request must be a valid JSON object.",
  MESSAGE_INVALID: "The mail server returned malformed or inconsistent message data.",
  MESSAGE_NOT_FOUND: "The message is no longer available. Refresh the inbox.",
  MESSAGE_TOO_LARGE: "The message or attachment exceeds the safety size limit.",
  NETWORK_ERROR: "Could not reach the mail server. Check the connection and IMAP access.",
  PAYLOAD_TOO_LARGE: "The request is too large.",
  SEARCH_FAILED: "Server search failed or does not support UTF-8; no local fallback was used.",
  STALE_ACCOUNT: "The active account changed. Select the account again.",
  STALE_UID: "The message ID is no longer valid. Refresh the inbox and select the message again.",
  STORAGE_ERROR: "Local mail storage is unavailable. Check disk space and folder permissions.",
  SYNC_FAILED: "The mail server did not confirm the change. Refresh and try again.",
  UIDVALIDITY_INVALID: "The server returned an invalid mailbox identifier. Access was stopped.",
};
const translator = locale => (key, ...args) => STRINGS[key][locale === 'zh-CN' ? 1 : 0].replace(/\{(\d+)\}/g, (_, i) => args[i] ?? '');
const errorDetail = error => {
  // Business details only: never store raw HTTP errors, request bodies or credentials.
  const detail = error?.detail || error?.data?.detail || error?.response?.data?.detail;
  return detail && { code: detail.code, message: detail.message };
};
const uiMessage = (key, ...details) => ({ key, detail: details[0], failed: details.length > 0 });
const errorLabel = (detail, t, locale, fallback) => {
  if (detail?.code === 'MISSING_RESULT') return t('missingResult');
  if (detail?.code === 'OPERATION_FAILED') return t('errorFallback');
  if (locale === 'zh-CN' && typeof detail?.message === 'string') return detail.message;
  return Object.hasOwn(EN_ERRORS, detail?.code) ? EN_ERRORS[detail.code] : t(fallback);
};
const resultError = (detail, t, locale) => errorLabel(typeof detail === 'string' ? { message: detail } : detail, t, locale, 'resultFallback');
const renderMessage = ({ key, detail, failed }, t, locale) => failed
  ? `${t(key)}${locale === 'zh-CN' ? '：' : ': '}${errorLabel(detail, t, locale, 'errorFallback')}`
  : t(key);

function LanguageSetting({ language }) {
  const locale = useValue(language.value);
  const label = translator(locale)('language');
  return h('label', { lang: locale, style: { display: 'flex', gap: 12, alignItems: 'center' }, children: [label,
    h('select', { 'aria-label': label, value: locale, onChange: event => language.set(event.target.value), style: { font: 'inherit', color: 'var(--ui-text-primary)', background: 'var(--ui-bg-quaternary)', border: '1px solid var(--ui-stroke-secondary)', borderRadius: 4, padding: '4px 8px' }, children: [
      h('option', { value: 'en', lang: 'en', children: 'English' }),
      h('option', { value: 'zh-CN', lang: 'zh-CN', children: '简体中文' }),
    ] }),
  ] });
}

const EMPTY = { items: [], total: 0, page: 1, page_size: 50, counts: { inbox: 0, unread: 0, starred: 0 }, last_refresh: null };
const enc = encodeURIComponent;
const dateText = (value, locale) => { const d = new Date(value); return Number.isNaN(d.valueOf()) ? (value || '—') : d.toLocaleString(locale); };
const compactDate = (value, locale) => { const d = new Date(value); return Number.isNaN(d.valueOf()) ? '—' : d.toLocaleDateString(locale, { month: '2-digit', day: '2-digit' }); };
const button = (label, onClick, disabled = false, text = label, extra = {}) => h(Button, { variant: 'ghost', size: 'sm', type: 'button', 'aria-label': label, onClick, disabled, children: text, ...extra });
// Native SVGs keep the plugin independent of optional SDK icon exports.
const ICON_PATHS = {
  inbox: ['M4 4h16l2 11v5H2v-5L4 4Z', 'M2 15h6l2 3h4l2-3h6'],
  unread: ['M3 5h18v14H3Z', 'm3 7 9 6 9-6', 'M17 3h5v5'],
  starred: ['m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9L12 3Z'],
  close: ['m6 6 12 12M6 18 18 6'],
  attachment: ['m8 12 7-7a4 4 0 0 1 6 6L10 22a6 6 0 0 1-8-8L13 3']
};
const icon = name => h('svg', { className: 'mr-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false, children: ICON_PATHS[name].map((d, i) => h('path', { d }, i)) });
const CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; img-src 'none'; style-src 'none'; script-src 'none'; connect-src 'none'; navigate-to 'none'";
const styles = `
.mail-reader{position:relative;display:flex;flex-direction:column;height:100%;min-height:400px;color:var(--ui-text-primary);background:inherit;font:inherit}
.mail-reader *{box-sizing:border-box}.mail-reader :is(button,input){font-family:inherit}.mail-reader .mr-tools{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--ui-stroke-secondary)}
.mail-reader h2{font-size:17px;margin:0;overflow-wrap:anywhere}.mail-reader p{margin:8px 0}.mail-reader .mr-muted{color:var(--ui-text-tertiary);font-size:11px}.mail-reader .mr-icon{width:16px;height:16px;flex-shrink:0;vertical-align:middle}
.mail-reader .mr-workspace{display:grid;grid-template-columns:145px minmax(0,1fr) minmax(0,0fr);flex:1;min-height:0;overflow:hidden;transition:grid-template-columns 200ms ease}.mail-reader .mr-workspace[data-reader-open=true]{grid-template-columns:145px minmax(0,var(--mr-list-fr,1fr)) minmax(0,var(--mr-reader-fr,.85fr))}
.mail-reader .mr-nav{padding:16px 10px;border-right:1px solid var(--ui-stroke-secondary);display:flex;flex-direction:column;gap:8px;overflow:auto}.mail-reader .mr-nav button{display:flex;align-items:center;width:100%;min-height:28px;padding:6px 8px;justify-content:flex-start;gap:8px;color:var(--ui-text-primary)}.mail-reader .mr-nav button[aria-pressed=true]{background:var(--ui-control-active-background);font-weight:600}.mail-reader .mr-nav-label{white-space:pre}.mail-reader .mr-account{margin-top:auto;overflow-wrap:anywhere;padding-top:20px;border-top:1px solid var(--ui-stroke-secondary)}
.mail-reader .mr-list{display:flex;flex-direction:column;min-width:0;min-height:0}.mail-reader .mr-tools{flex-wrap:wrap}.mail-reader .mr-search{display:flex;gap:6px;flex:1}.mail-reader .mr-search input{min-width:70px;flex:1}.mail-reader .mr-search button{background:var(--ui-bg-quaternary);color:var(--ui-text-primary)}
.mail-reader .mr-table-scroll{overflow:auto;flex:1;min-height:120px}.mail-reader table{width:100%;border-collapse:collapse;table-layout:fixed}.mail-reader th{color:var(--ui-text-tertiary);font-weight:400;text-align:left;position:sticky;top:0;background:var(--mr-surface,Canvas);background-clip:padding-box;box-shadow:0 1px 0 var(--ui-stroke-secondary);z-index:2}.mail-reader th,.mail-reader td{height:38px;padding:5px 6px;border-bottom:1px solid var(--ui-stroke-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mail-reader th:nth-child(1){width:30px}.mail-reader th:nth-child(2){width:38px}.mail-reader :is(th,td):nth-child(2){text-overflow:clip}.mail-reader th:nth-child(3){width:100px}.mail-reader th:nth-child(5){width:90px}.mail-reader tr[data-selected=true]{background:var(--ui-control-active-background)}.mail-reader tr[data-unread=true] td:nth-child(3),.mail-reader tr[data-unread=true] td:nth-child(4){font-weight:650}.mail-reader tbody tr{cursor:pointer}.mail-reader tr:focus-visible{outline:2px solid var(--ui-text-secondary);outline-offset:-2px}
.mail-reader .mr-star,.mail-reader .mr-star:hover,.mail-reader .mr-star:active,.mail-reader .mr-star[aria-pressed=true]{display:inline-flex;align-items:center;justify-content:center;padding:0;width:24px;height:26px;min-width:0;background:transparent;border:0;box-shadow:none;color:var(--ui-text-tertiary);cursor:pointer}.mail-reader .mr-star svg{fill:none}.mail-reader .mr-star[aria-pressed=true] svg{color:var(--ui-accent,var(--accent));fill:var(--ui-accent,var(--accent));stroke:var(--ui-accent,var(--accent))}.mail-reader .mr-star:focus-visible{outline:2px solid var(--ui-accent);outline-offset:1px}.mail-reader .mr-star:disabled{cursor:default;opacity:.5}
.mail-reader .mr-reader{position:relative;min-width:0;min-height:0;overflow:hidden;opacity:0;transform:translateX(12px);pointer-events:none;transition:opacity 200ms ease,transform 200ms ease}.mail-reader .mr-workspace[data-reader-open=true] .mr-reader{opacity:1;transform:translateX(0);pointer-events:auto}.mail-reader .mr-reader-card{height:calc(100% - 24px);min-height:0;margin:12px;border:1px solid var(--ui-stroke-secondary);border-radius:8px;display:flex;flex-direction:column;overflow:hidden;background:inherit}.mail-reader .mr-reader-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid var(--ui-stroke-secondary);flex-shrink:0}.mail-reader .mr-reader-scroll{overflow:auto;min-height:0;padding:20px;flex:1}.mail-reader .mr-sender{display:flex;align-items:center;gap:10px;margin:18px 0 12px;overflow-wrap:anywhere}.mail-reader .mr-avatar{display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex-shrink:0;border-radius:50%;background:var(--ui-bg-quaternary);color:var(--ui-text-secondary)}.mail-reader .mr-reader-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.mail-reader .mr-body{border-top:1px solid var(--ui-stroke-secondary);padding-top:16px;margin-top:16px}.mail-reader .mr-attachments{border-top:1px solid var(--ui-stroke-secondary);margin-top:20px;padding-top:12px}.mail-reader .mr-attachment{display:flex;align-items:center;gap:10px;padding:12px;margin:8px 0;border:1px solid var(--ui-stroke-secondary);border-radius:6px}.mail-reader .mr-attachment button{min-width:0;max-width:100%;height:auto;white-space:normal;overflow-wrap:anywhere;text-align:left;justify-content:flex-start}
.mail-reader iframe{border:0;width:100%;height:420px;background:inherit;color:inherit}.mail-reader pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.85}.mail-reader .mr-empty{padding:35px 20px;text-align:center;color:var(--ui-text-secondary)}.mail-reader .mr-notice{padding:8px 12px;border-bottom:1px solid var(--ui-stroke-secondary);color:var(--ui-text-secondary)}.mail-reader .mr-results{max-height:120px;overflow:auto;padding:8px 12px;font-size:12px}.mail-reader .mr-footer{padding:8px 12px;border-top:1px solid var(--ui-stroke-secondary);color:var(--ui-text-tertiary);font-size:11px}.mail-reader .mr-settings{padding:16px;border-bottom:1px solid var(--ui-stroke-secondary);display:grid;gap:10px}.mail-reader .mr-setting-fields{display:grid;grid-template-columns:1fr 1fr auto;gap:12px;align-items:end}.mail-reader .mr-setting-fields label{display:grid;gap:5px}
@media(max-width:1000px){.mail-reader .mr-workspace{grid-template-columns:115px minmax(0,1fr) minmax(0,0fr)}.mail-reader .mr-workspace[data-reader-open=true]{grid-template-columns:115px minmax(0,var(--mr-list-fr,1fr)) minmax(0,var(--mr-reader-fr,.85fr))}.mail-reader th:nth-child(3){width:78px}.mail-reader th:nth-child(5){width:72px}.mail-reader .mr-setting-fields{grid-template-columns:1fr}.mail-reader .mr-reader-scroll{padding:14px}}
.mail-reader .mr-workspace[data-resizing=true]{transition:none;user-select:none;cursor:col-resize}.mail-reader .mr-workspace[data-resizing=true] iframe{pointer-events:none}.mail-reader .mr-splitter{position:absolute;left:0;top:0;bottom:0;width:9px;z-index:5;cursor:col-resize;touch-action:none;outline:none}.mail-reader .mr-splitter::after{content:'';position:absolute;left:3px;top:12px;bottom:12px;width:2px;background:var(--ui-stroke-secondary);border-radius:2px}.mail-reader .mr-splitter:hover::after,.mail-reader .mr-splitter:focus-visible::after,.mail-reader .mr-workspace[data-resizing=true] .mr-splitter::after{background:var(--ui-accent,var(--accent))}.mail-reader .mr-more-status{padding:10px 12px;color:var(--ui-text-secondary);display:flex;gap:8px;align-items:center}
.mail-reader .mr-account-label{min-width:0;overflow-wrap:anywhere;white-space:normal;text-align:left;flex:1}.mail-reader .mr-account .mr-account-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mail-reader .mr-account-popup{position:absolute;z-index:20;overflow:auto;padding:6px;background:var(--mr-surface,Canvas);color:var(--ui-text-primary);border:1px solid var(--ui-stroke-secondary);border-radius:8px;box-shadow:0 4px 18px color-mix(in srgb,var(--ui-text-primary) 12%,transparent)}.mail-reader .mr-account-option{width:100%;height:auto;min-height:34px;display:flex;gap:10px;justify-content:space-between;padding:7px 10px;color:var(--ui-text-primary)}.mail-reader .mr-account-option[aria-checked=true],.mail-reader .mr-added-account[aria-pressed=true]{background:var(--ui-control-active-background);color:var(--ui-text-primary);font-weight:600}.mail-reader .mr-added-accounts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.mail-reader .mr-added-account{height:auto;white-space:normal;overflow-wrap:anywhere}
@media(prefers-reduced-motion:reduce){.mail-reader .mr-workspace,.mail-reader .mr-reader{transition-duration:0s;transform:none}}
`;

function ThemedHtmlBody({ html, onRendered, onError, t }) {
  const container = useRef(null);
  const [layoutReady, setLayoutReady] = useState(() => typeof window === 'undefined');
  const [palette, setPalette] = useState({ foreground: 'CanvasText', background: 'Canvas', fontFamily: 'sans-serif', fontSize: 'medium' });
  const [nonce] = useState(() => globalThis.crypto?.randomUUID?.().replaceAll('-', '') || null);
  useEffect(() => {
    if (typeof window === 'undefined' || !container.current) return;
    const root = container.current.closest('.mail-reader');
    // Chromium can leave a sandboxed document unpainted when first mounted at zero width.
    const ready = () => { if (container.current?.getBoundingClientRect().width > 0) setLayoutReady(true); };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(ready) : null;
    resize?.observe(container.current);
    ready();
    const safeColor = (value, fallback) => value && value.length < 128 && /^[a-zA-Z0-9\s.,()%/+_-]+$/.test(value) && window.CSS?.supports('color', value) ? value : fallback;
    const update = () => {
      if (!root) return;
      const computed = window.getComputedStyle(root);
      const foreground = safeColor(computed.color, 'CanvasText');
      const family = computed.fontFamily;
      const fontFamily = family && family.length < 512 && !/[;<>{}\\]/.test(family) && window.CSS?.supports('font-family', family) ? family : 'sans-serif';
      const fontSize = /^\d+(?:\.\d+)?px$/.test(computed.fontSize) ? computed.fontSize : 'medium';
      let background = 'Canvas';
      for (let el = root; el; el = el.parentElement) {
        const value = window.getComputedStyle(el).backgroundColor;
        if (value && value !== 'transparent' && !/^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(value)) { background = safeColor(value, 'Canvas'); break; }
      }
      setPalette(previous => previous.foreground === foreground && previous.background === background && previous.fontFamily === fontFamily && previous.fontSize === fontSize ? previous : { foreground, background, fontFamily, fontSize });
    };
    update();
    const observer = new MutationObserver(update);
    for (let el = root; el; el = el.parentElement) observer.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'] });
    return () => { observer.disconnect(); resize?.disconnect(); };
  }, []);
  // Only this random-nonce, host-generated style is permitted. Email CSS stays blocked.
  const policy = nonce ? CSP.replace("style-src 'none'", `style-src 'nonce-${nonce}'`) : CSP;
  const theme = nonce ? `<style nonce="${nonce}">html,body{margin:0;background:${palette.background};color:${palette.foreground};font-family:${palette.fontFamily};font-size:${palette.fontSize};line-height:1.85;overflow-wrap:anywhere}p{margin:0 0 12px}</style>` : '';
  return h('div', { ref: container, children: layoutReady ? h('iframe', { 'aria-label': t('body'), title: t('isolatedBody'), sandbox: '', referrerPolicy: 'no-referrer', srcDoc: `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">${theme}</head><body>${html}</body></html>`, onLoad: onRendered, onError }, `${palette.foreground}:${palette.background}:${palette.fontFamily}:${palette.fontSize}`) : h('p', { className: 'mr-muted', children: t('renderingBody') }) });
}

function PlainBody({ text, onRendered, t }) {
  useEffect(() => { onRendered(); }, []);
  return h('pre', { 'data-testid': 'mail-plain-body', children: text || t('emptyBody') });
}

export function MailPage({ ctx, language }) {
  const [, forceScopeRead] = useState(0);
  const profile = useValue(host.state.profile);
  const gateway = useValue(host.state.gateway);
  const epoch = gatewayActivationEpoch();
  // A keyed child drops *all* cached data/password/selection on route or socket scope changes.
  return h(MailScope, { ctx, language, profile, gateway, epoch, recoverScope: () => forceScopeRead(n => n + 1) }, JSON.stringify([profile, gateway, epoch]));
}

function MailScope({ ctx, language, profile, gateway, epoch, recoverScope }) {
  const locale = useValue(language.value);
  const t = translator(locale);
  const [account, setAccount] = useState(null);
  const [accountMenu, setAccountMenu] = useState(false), [switching, setSwitching] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ left: 12, bottom: 64, maxHeight: 260, width: 240 });
  const accountRef = useRef(null), switchLock = useRef(false), accountMenuRef = useRef(null), accountAnchorRef = useRef(null);
  const [list, setList] = useState(EMPTY);
  const [view, setView] = useState('inbox');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [checked, setChecked] = useState([]);
  const [selected, setSelected] = useState(null);
  const [readerOpen, setReaderOpen] = useState(false);
  const [readerShare, setReaderShare] = useState(.46);
  const [resizing, setResizing] = useState(false);
  const workspaceRef = useRef(null), rootRef = useRef(null), scrollRef = useRef(null), dragRef = useRef(null);
  const readerOpenRef = useRef(false);
  const [detail, setDetail] = useState(null);
  const [bodyError, setBodyError] = useState('');
  const [notice, setNotice] = useState('');
  const [results, setResults] = useState([]);
  const [listBusy, setListBusy] = useState(false);
  const [flagBusy, setFlagBusy] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState('');
  const listLoadLock = useRef(false), moreLock = useRef(null), continuationVersion = useRef(0);
  const renderedContinuationVersion = continuationVersion.current;
  const [readState, setReadState] = useState('');
  const [settings, setSettings] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState('');
  const active = useRef(true), revision = useRef(0), listToken = useRef(0), bodyToken = useRef(0);
  const flagsLock = useRef(false), saveLock = useRef(false), downloadLock = useRef(false);
  const seenAttempt = useRef(-1), manualUnread = useRef(-1);
  const renderedRevision = revision.current;
  const live = (rev = renderedRevision) => {
    if (!active.current || rev !== revision.current) return false;
    if (host.state.profile.get() !== profile || host.state.gateway.get() !== gateway || gatewayActivationEpoch() !== epoch) {
      // Fail closed for this gesture/result, but remount against the new scope.
      // This also covers epoch-only activation changes with no atom notification.
      recoverScope();
      return false;
    }
    return true;
  };
  const clearDetail = () => { dragRef.current = null; setResizing(false); bodyToken.current++; readerOpenRef.current = false; setReaderOpen(false); setSelected(null); setDetail(null); setBodyError(''); setReadState(''); };
  const closeDetail = () => {
    if (!live()) return;
    // Invalidate synchronously, before React commits or a queued iframe/body completes.
    dragRef.current = null; setResizing(false);
    bodyToken.current++; readerOpenRef.current = false; setReaderOpen(false);
    // No transitionend is emitted when reduced motion disables transitions.
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) clearDetail();
  };
  const finishReaderClose = event => {
    // Ignore child transitions and obsolete close events after a rapid reopen.
    if (event.target === event.currentTarget && !readerOpenRef.current) clearDetail();
  };

  async function mailRest(path, options = {}, rev = renderedRevision) {
    if (!live(rev) || accountRef.current === null) throw new Error('Account scope unavailable');
    const id = accountRef.current.id;
    if (id) {
      if (options.method === 'POST') options = { ...options, body: { ...options.body, account_id: id } };
      else path += `${path.includes('?') ? '&' : '?'}account_id=${enc(id)}`;
    }
    return ctx.rest(path, options);
  }

  async function loadList(targetView = view, targetSearch = search, page = 1, remote = false, refresh = false, rev = renderedRevision) {
    if (!live(rev) || accountRef.current === null || flagsLock.current || saveLock.current) return;
    const token = ++listToken.current;
    continuationVersion.current++;
    listLoadLock.current = true; moreLock.current = null; setMoreBusy(false); setMoreError('');
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    clearDetail(); setChecked([]); setResults([]); setListBusy(true); setNotice('');
    setView(targetView); setSearch(targetSearch);
    // Preserve confirmed cached rows when refreshing/paging the same result set offline.
    // Never retain local rows under a failed server-search label.
    if (targetView !== view || targetSearch !== search) setList(EMPTY);
    const path = refresh ? '/refresh' : targetSearch ? `/search?q=${enc(targetSearch)}&page=${page}` : `/messages?view=${targetView}&page=${page}${remote ? '&remote=true' : ''}`;
    try {
      const data = await mailRest(path, refresh ? { method: 'POST', body: {} } : {}, rev);
      if (live(rev) && token === listToken.current) setList({ ...data, nextPage: data.page + 1, endReached: data.page * data.page_size >= data.total });
    } catch (error) {
      if (live(rev) && token === listToken.current) setNotice(uiMessage(targetSearch ? 'searchFailed' : 'listFailed', errorDetail(error)));
    } finally { if (live(rev) && token === listToken.current) { continuationVersion.current++; listLoadLock.current = false; setListBusy(false); } }
  }

  async function loadMore(retry = false) {
    if (!live() || renderedContinuationVersion !== continuationVersion.current || !account?.configured || listLoadLock.current || moreLock.current || flagsLock.current || saveLock.current || (moreError && !retry) || list.total <= 0 || list.endReached) return;
    // Advance server pages independently of ID deduplication. Only local flag-filter
    // membership changes rewind this cursor to repair shifted offsets.
    const nextPage = list.nextPage || list.page + 1;
    const rev = revision.current, token = ++listToken.current;
    const request = { rev, token }; continuationVersion.current++; moreLock.current = request;
    setMoreBusy(true); setMoreError('');
    const path = search ? `/search?q=${enc(search)}&page=${nextPage}` : `/messages?view=${view}&page=${nextPage}&remote=true`;
    try {
      const data = await mailRest(path, {}, rev);
      if (!live(rev) || token !== listToken.current || moreLock.current !== request) return;
      if (!Array.isArray(data.items) || data.page !== nextPage) throw new Error('Invalid continuation');
      setList(previous => {
        const merged = new Map((previous.pageItems || previous.items).map(item => [item.id, item]));
        for (const item of data.items) merged.set(item.id, { ...merged.get(item.id), ...item });
        const pageItems = [...merged.values()];
        const items = search ? pageItems : pageItems.filter(item => view === 'inbox' || (view === 'unread' ? item.unread : item.starred));
        return { ...previous, ...data, items, pageItems, nextPage: nextPage + 1, endReached: nextPage * data.page_size >= data.total };
      });
    } catch (error) {
      if (live(rev) && token === listToken.current && moreLock.current === request) setMoreError(uiMessage('moreFailed', errorDetail(error)));
    } finally {
      if (live(rev) && moreLock.current === request) { continuationVersion.current++; moreLock.current = null; setMoreBusy(false); }
    }
  }

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    // A filtered row can disappear without producing a scroll event. Fill any
    // remaining viewport space, and recheck when the viewport is resized.
    const fillViewport = () => {
      if (scroll.clientHeight > 0 && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 96) void loadMore();
    };
    fillViewport();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(fillViewport); observer.observe(scroll);
    return () => observer.disconnect();
  }, [list, account?.configured, listBusy, moreBusy, flagBusy, moreError]);

  function readerBounds() {
    const root = workspaceRef.current;
    const rect = root?.getBoundingClientRect();
    const nav = root?.querySelector('.mr-nav')?.getBoundingClientRect().width || 0;
    const available = Math.max(0, (rect?.width || 0) - nav);
    const min = available ? Math.max(.2, Math.min(260, available / 3) / available) : .2;
    return { rect, nav, available, min, max: 1 - min };
  }
  function setShare(value) {
    const { min, max } = readerBounds();
    setReaderShare(previous => Math.max(min, Math.min(max, typeof value === 'function' ? value(previous) : value)));
  }
  function startResize(event) {
    if (!live() || !readerOpenRef.current || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    dragRef.current = event.pointerId; setResizing(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveResize(event) {
    if (!live() || !readerOpenRef.current || dragRef.current !== event.pointerId) return;
    const { rect, nav, available } = readerBounds();
    if (available) setShare(1 - (event.clientX - rect.left - nav) / available);
  }
  function stopResize(event) {
    if (dragRef.current !== event.pointerId) return;
    dragRef.current = null; setResizing(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function resizeKey(event) {
    if (!live() || !readerOpenRef.current) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    if (event.key === 'Home') setShare(readerBounds().min);
    else if (event.key === 'End') setShare(readerBounds().max);
    else setShare(previous => previous + (event.key === 'ArrowLeft' ? .025 : -.025));
  }

  useEffect(() => {
    if (typeof window === 'undefined' || !rootRef.current) return;
    const root = rootRef.current;
    const update = () => {
      let surface = 'Canvas';
      for (let el = root; el; el = el.parentElement) {
        const color = window.getComputedStyle(el).backgroundColor;
        const alpha = color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/);
        if (color && color !== 'transparent' && !(alpha && Number(alpha[1]) < 1) && !/\/\s*(?:0(?:\.\d+)?|\.\d+|\d{1,2}%)\s*\)$/.test(color)) { surface = color; break; }
      }
      if (root.style.getPropertyValue('--mr-surface') !== surface) root.style.setProperty('--mr-surface', surface);
    };
    update();
    const observer = new MutationObserver(update);
    for (let el = root; el; el = el.parentElement) observer.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    active.current = true;
    const rev = revision.current;
    ctx.rest('/account').then(async data => {
      if (!live(rev)) return;
      accountRef.current = data; setAccount(data); setEmail('');
      // Resolve account identity before mailbox reads, then cache before the one entry refresh.
      const cachedList = loadList('inbox', '', 1, false, false, rev);
      const entryListToken = listToken.current, entryBodyToken = bodyToken.current;
      await cachedList;
      if (data.configured && live(rev) && entryListToken === listToken.current && entryBodyToken === bodyToken.current && !switchLock.current) {
        await loadList('inbox', '', 1, false, true, rev);
      }
    }).catch(error => { if (live(rev)) setNotice(uiMessage('accountFailed', errorDetail(error))); });
    return () => { active.current = false; revision.current++; bodyToken.current++; listToken.current++; };
  }, []);

  async function changeFlags(ids, flag, value, autoToken = null) {
    if (!live() || !ids.length || saveLock.current || switchLock.current) return false;
    if (flagsLock.current || moreLock.current) { if (autoToken !== null) setReadState('failed'); return false; }
    // Manual unread suppresses an iframe load/effect that was queued before this explicit action.
    if (flag === 'seen' && !value && selected && ids.includes(selected.id)) { manualUnread.current = bodyToken.current; seenAttempt.current = bodyToken.current; setReadState('manual'); }
    flagsLock.current = true; setFlagBusy(true); setResults([]);
    const rev = revision.current, pageToken = listToken.current;
    try {
      const data = await mailRest('/flags', { method: 'POST', body: { ids, flag, value } }, rev);
      if (!live(rev)) return false;
      const confirmed = ids.map(id => data.results?.find(r => r.id === id) || { id, ok: false, error: { code: 'MISSING_RESULT' } });
      setResults(confirmed);
      if (pageToken === listToken.current) {
        setList(previous => {
          const counts = { ...previous.counts };
          // Keep this page's confirmed rows even when a flag filter hides one:
          // explicitly marking the opened row unread must restore it and its count.
          const items = (previous.pageItems || previous.items).map(item => {
            const r = confirmed.find(x => x.id === item.id);
            if (!r?.ok) return item;
            const next = { ...item, ...(typeof r.unread === 'boolean' ? { unread: r.unread } : {}), ...(typeof r.starred === 'boolean' ? { starred: r.starred } : {}) };
            counts.unread += Number(next.unread) - Number(item.unread); counts.starred += Number(next.starred) - Number(item.starred);
            return next;
          });
          const filtered = search ? items : items.filter(m => view === 'inbox' || (view === 'unread' ? m.unread : m.starred));
          const total = Math.max(0, previous.total - previous.items.length + filtered.length);
          const membershipChanged = filtered.length !== previous.items.length || filtered.some((item, index) => item.id !== previous.items[index]?.id);
          return { ...previous, items: filtered, pageItems: items, counts, total,
            nextPage: membershipChanged ? Math.floor(filtered.length / previous.page_size) + 1 : previous.nextPage,
            endReached: membershipChanged ? filtered.length >= total : previous.endReached };
        });
        setSelected(item => {
          if (!item) return item;
          const r = confirmed.find(x => x.id === item.id);
          return r?.ok ? { ...item, ...(typeof r.unread === 'boolean' ? { unread: r.unread } : {}), ...(typeof r.starred === 'boolean' ? { starred: r.starred } : {}) } : item;
        });
      }
      const ok = confirmed.every(r => r.ok);
      if (autoToken !== null && autoToken === bodyToken.current) setReadState(ok ? 'synced' : 'failed');
      return ok;
    } catch (error) {
      if (live(rev)) {
        setResults(ids.map(id => ({ id, ok: false, error: errorDetail(error) ?? { code: 'OPERATION_FAILED' } })));
        if (autoToken !== null && autoToken === bodyToken.current) setReadState('failed');
      }
      return false;
    } finally { if (live(rev)) { continuationVersion.current++; flagsLock.current = false; setFlagBusy(false); } }
  }

  useEffect(() => {
    if (!moreBusy && readState === 'waiting' && detail) rendered(detail.message, detail.token);
  }, [moreBusy, readState, detail]);

  function rendered(message, token) {
    if (!live() || !readerOpenRef.current || token !== bodyToken.current || seenAttempt.current === token || manualUnread.current === token) return;
    // Do not misreport an in-flight scroll read as a server write failure.
    if (moreLock.current && message.unread) { setReadState('waiting'); return; }
    seenAttempt.current = token;
    if (!message.unread) { setReadState('synced'); return; }
    setReadState('syncing');
    void changeFlags([message.id], 'seen', true, token);
  }

  async function open(message) {
    if (!live() || saveLock.current || switchLock.current || listLoadLock.current) return;
    const rev = revision.current, token = ++bodyToken.current;
    readerOpenRef.current = true; setReaderOpen(true);
    setSelected(message); setDetail(null); setBodyError(''); setReadState('');
    try {
      const body = await mailRest(`/messages/${enc(message.id)}/body`, {}, rev);
      if (live(rev) && token === bodyToken.current) {
        if (body.id !== message.id) { setBodyError(uiMessage('bodyMismatch')); return; }
        setDetail({ body, token, message });
      }
    } catch (error) { if (live(rev) && token === bodyToken.current) setBodyError(uiMessage('bodyFailed', errorDetail(error))); }
  }

  async function download(attachment, loaded) {
    if (!live() || !readerOpenRef.current || downloadLock.current || saveLock.current || switchLock.current || loaded.token !== bodyToken.current) return;
    const rev = revision.current;
    downloadLock.current = true; setDownloading(attachment.id); setNotice('');
    try {
      // Capture synchronously in the explicit click handler, BEFORE this REST read.
      const save = captureGatewayFileDownload();
      const file = await mailRest(`/messages/${enc(loaded.message.id)}/attachments/${enc(attachment.id)}`, { method: 'POST', body: {} }, rev);
      if (live(rev) && readerOpenRef.current && loaded.token === bodyToken.current) await save(file.path, file.name);
    } catch (error) { if (live(rev) && readerOpenRef.current && loaded.token === bodyToken.current) setNotice(uiMessage('downloadFailed', errorDetail(error))); }
    finally { if (live(rev)) { downloadLock.current = false; setDownloading(''); } }
  }

  function closeAccountMenu(focus = false) {
    setAccountMenu(false);
    if (focus) accountAnchorRef.current?.focus?.();
  }

  function toggleAccountMenu(event) {
    if (!live() || switchLock.current || saveLock.current) return;
    if (accountMenu) { closeAccountMenu(); return; }
    accountAnchorRef.current = event.currentTarget;
    const anchor = event.currentTarget?.getBoundingClientRect?.(), root = rootRef.current?.getBoundingClientRect?.();
    if (anchor && root) {
      const roomAbove = anchor.top - root.top - 8, width = Math.min(260, Math.max(96, root.width - 16));
      setMenuPosition({ left: Math.max(8, Math.min(anchor.left - root.left, root.width - width - 8)), width,
        ...(roomAbove >= 96 ? { bottom: root.bottom - anchor.top + 4, maxHeight: Math.min(280, roomAbove) } : { top: anchor.bottom - root.top + 4, maxHeight: Math.max(48, Math.min(280, root.bottom - anchor.bottom - 8)) }) });
    }
    setAccountMenu(true);
  }

  function accountMenuKey(event) {
    if (event.key === 'Escape') { event.preventDefault(); closeAccountMenu(true); return; }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...(accountMenuRef.current?.querySelectorAll('[role=menuitemradio]') || [])];
    if (!items.length) return;
    const index = items.indexOf(event.target);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  }

  useEffect(() => {
    if (!accountMenu || typeof document === 'undefined') return;
    const outside = event => {
      if (!accountMenuRef.current?.contains(event.target) && !accountAnchorRef.current?.contains(event.target)) closeAccountMenu();
    };
    const dismiss = event => { if (!accountMenuRef.current?.contains(event.target)) closeAccountMenu(); };
    const key = event => { if (event.key === 'Escape') { event.preventDefault(); closeAccountMenu(true); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    // Reopening recalculates coordinates after a host pane resize or page scroll.
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    accountMenuRef.current?.querySelector('[aria-checked=true]')?.focus();
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); window.removeEventListener('resize', dismiss); window.removeEventListener('scroll', dismiss, true); };
  }, [accountMenu]);

  async function selectAccount(id) {
    if (!live() || switchLock.current || saveLock.current) return;
    closeAccountMenu();
    if (accountRef.current?.id === id) return;
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id) || !account?.accounts?.some(item => item.id === id)) return;
    const previous = accountRef.current || account, rev = ++revision.current;
    switchLock.current = true; setSwitching(true); accountRef.current = null;
    setAccount({ ...previous, id: '', email: '', configured: false });
    listToken.current++; continuationVersion.current++; bodyToken.current++;
    listLoadLock.current = false; moreLock.current = null; flagsLock.current = false; downloadLock.current = false;
    setListBusy(false); setMoreBusy(false); setMoreError(''); setFlagBusy(false); setDownloading('');
    clearDetail(); setList(EMPTY); setChecked([]); setResults([]); setQuery(''); setSearch(''); setView('inbox'); setPassword(''); setEmail(''); setNotice('');
    seenAttempt.current = -1; manualUnread.current = -1;
    try {
      await ctx.rest('/accounts/select', { method: 'POST', body: { account_id: id } });
      if (!live(rev)) return;
      const data = await ctx.rest('/account');
      if (!live(rev)) return;
      if (!data.configured || data.id !== id || !data.accounts?.some(item => item.id === id)) throw new Error('Unverified account selection');
      accountRef.current = data; setAccount(data);
      await loadList('inbox', '', 1, false, false, rev);
      if (live(rev)) await loadList('inbox', '', 1, false, true, rev);
    } catch (error) {
      if (live(rev)) { accountRef.current = null; setAccount({ ...previous, id: '', email: '', configured: false }); setNotice(uiMessage('switchFailed', errorDetail(error))); }
    } finally { if (live(rev)) { switchLock.current = false; setSwitching(false); } }
  }

  async function saveAccount() {
    if (!live() || !accountRef.current || saveLock.current || switchLock.current || flagsLock.current || downloadLock.current) return;
    if (!/^[^\s@]+@(163|126)\.com$/.test(email) || !password) { setNotice(uiMessage('accountRequired')); return; }
    saveLock.current = true; setSaving(true);
    const rev = revision.current, previousId = accountRef.current.id, secret = password;
    setPassword('');
    try {
      const data = await ctx.rest('/accounts', { method: 'POST', body: { email, authorization_code: secret } });
      if (!live(rev)) return;
      // The backend returns a read-back of the persisted registry, without any code.
      if (!data.accounts?.some(item => item.email === email)) throw new Error('Unverified account addition');
      if (previousId && previousId !== data.id) { clearDetail(); setList(EMPTY); setChecked([]); setResults([]); listToken.current++; continuationVersion.current++; }
      accountRef.current = data; setAccount(data); setEmail('');
      setNotice(uiMessage(previousId ? 'accountAdded' : 'accountSaved'));
    } catch (error) { if (live(rev)) setNotice(uiMessage('saveFailed', errorDetail(error))); }
    finally { if (live(rev)) { saveLock.current = false; setSaving(false); setPassword(''); } }
  }

  const disabled = flagBusy || saving || switching || !account;
  // Wait for the initial identity lookup; after a failure only UI preferences are available.
  const settingsDisabled = saving || switching || (!account && notice?.key !== 'accountFailed');
  const selectedIds = checked.filter(id => list.items.some(m => m.id === id));
  const closeSettings = () => { setSettings(false); setPassword(''); setEmail(''); };
  const toggleSettings = () => { if (!live()) return; closeAccountMenu(); setPassword(''); setEmail(''); setSettings(!settings); };
  const external = async (link, loaded) => {
    if (!live() || !readerOpenRef.current || loaded.token !== bodyToken.current || !/^https?:\/\//i.test(link.url)) return;
    const rev = revision.current;
    try {
      const opened = await ctx.os.openExternal(link.url);
      if (opened === false && live(rev)) setNotice(uiMessage('externalUnsupported'));
    } catch {
      if (live(rev)) setNotice(uiMessage('externalFailed'));
    }
  };

  return h('section', { ref: rootRef, className: 'mail-reader', lang: locale, 'aria-label': t('mail'), tabIndex: -1, children: [
    h('style', { children: styles }),
    h(Dialog, { open: settings, onOpenChange: open => { if (!open) closeSettings(); }, children:
      h(DialogContent, { 'aria-label': t('settingsDialog'), onCloseAutoFocus: event => { event.preventDefault(); const root = rootRef.current, trigger = root?.querySelector('[data-mail-settings-trigger]'); (trigger && !trigger.disabled ? trigger : root)?.focus(); }, style: { width: 'min(620px, calc(100vw - 32px))', maxWidth: 620, maxHeight: 'calc(100dvh - 48px)', overflowY: 'auto', font: 'inherit' }, children:
        h('section', { className: 'mail-reader mr-settings', lang: locale, 'aria-label': t('settingsForm'), style: { height: 'auto', minHeight: 0, padding: 0, border: 0, gap: 12 }, children: [
      h(DialogHeader, { children: [h(DialogTitle, { children: t('settingsTitle') }), h(DialogDescription, { children: t('settingsDescription') })] }),
      notice && h('div', { className: 'mr-notice', role: 'status', children: renderMessage(notice, t, locale) }),
      h(LanguageSetting, { language }),
      h('section', { 'aria-label': t('addedAccounts'), className: 'mr-added-accounts', children: [
        h('strong', { children: t('addedAccounts') }),
        ...(account?.accounts || []).map(item => button(t('viewAccount', item.id), () => selectAccount(item.id), saving || switching,
          `${item.email}${account?.id === item.id ? t('current') : ''}`, { className: 'mr-added-account', 'aria-pressed': account?.id === item.id })),
        !account?.accounts?.length && h('span', { className: 'mr-muted', children: t('noAccounts') })
      ] }),
      h('strong', { children: t('addAccount') }),
      h('div', { className: 'mr-setting-fields', children: [
        h('label', { children: [t('emailAddress'), h(Input, { 'aria-label': t('emailAddress'), type: 'email', value: email, disabled: saving || switching || !account, autoComplete: 'off', onChange: e => setEmail(e.target.value) })] }),
        h('label', { children: [t('authorizationField'), h(Input, { 'aria-label': t('authorizationCode'), type: 'password', value: password, disabled: saving || switching || !account, autoComplete: 'new-password', onChange: e => setPassword(e.target.value) })] }),
        button(t('saveAccount'), saveAccount, disabled || Boolean(downloading), saving ? t('saving') : t('saveAccount'))
      ] }),
      h('p', { className: 'mr-muted', children: t('privacyNotice') }),
      button(t('closeSettings'), closeSettings)
    ] })
      })
    }),
    accountMenu && h('div', { ref: accountMenuRef, className: 'mr-account-popup', role: 'menu', 'aria-label': t('accountMenu'), style: menuPosition, onKeyDown: accountMenuKey, children: [
      ...(account?.accounts || []).map(item => button(t('switchTo', item.id), () => selectAccount(item.id), saving || switching,
        [h('span', { className: 'mr-account-label', children: item.email }), h('span', { 'aria-hidden': true, children: account?.id === item.id ? '✓' : '' })],
        { className: 'mr-account-option', role: 'menuitemradio', 'aria-checked': account?.id === item.id })),
      !account?.accounts?.length && h('p', { className: 'mr-muted', children: t('noAccountsHelp') })
    ] }),
    !settings && notice && h('div', { className: 'mr-notice', role: 'status', children: renderMessage(notice, t, locale) }),
    h('div', { ref: workspaceRef, className: 'mr-workspace', 'data-reader-open': readerOpen, 'data-resizing': resizing, style: { '--mr-list-fr': `${1 - readerShare}fr`, '--mr-reader-fr': `${readerShare}fr` }, children: [
      h('aside', { className: 'mr-nav', children: [
        h('span', { className: 'mr-muted', children: t('mailbox') }),
        ...['inbox', 'unread', 'starred'].map(key => button(t(key), () => { setQuery(''); void loadList(key, '', 1); }, disabled, [icon(key), h('span', { className: 'mr-nav-label', children: t(key) }), h('span', { className: 'mr-muted', style: { marginLeft: 'auto' }, children: list.counts[key] ?? 0 })], { 'aria-pressed': view === key && !search, style: { color: 'var(--ui-text-primary)', ...(view === key && !search ? { background: 'var(--ui-control-active-background)' } : {}) } })),
        h('div', { className: 'mr-account', children: [button(t('switchAccount'), toggleAccountMenu, saving || switching || !account, [h('span', { className: 'mr-account-label', children: switching ? t('switching') : account?.email || t('noAccountConfigured') }), h('span', { 'aria-hidden': true, children: '⌄' })], { 'aria-haspopup': 'menu', 'aria-expanded': accountMenu, title: account?.email || t('chooseAccount') }), button(t('accountSettings'), toggleSettings, settingsDisabled, t('accountSettings'), { 'data-mail-settings-trigger': '' })] })
      ] }),
      h('main', { className: 'mr-list', children: [
        h('div', { className: 'mr-tools', children: [
          h('form', { className: 'mr-search', 'data-testid': 'mail-search-form', onSubmit: event => { event.preventDefault(); if (!disabled) void loadList(view, query.trim(), 1); }, children: [
            h(Input, { 'aria-label': t('searchLabel'), placeholder: t('searchPlaceholder'), value: query, onChange: e => setQuery(e.target.value) }),
            h(Button, { variant: 'ghost', size: 'sm', type: 'submit', disabled: disabled || !account?.configured, children: t('search') })
          ] }),
          button(t('clearSearch'), () => { setQuery(''); void loadList(view, '', 1); }, disabled)
        ] }),
        h('div', { ref: scrollRef, className: 'mr-table-scroll', 'aria-label': t('scrollRegion'), 'aria-busy': listBusy || moreBusy, onScroll: event => { const el = event.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 96) void loadMore(); }, children: [
          h('table', { 'aria-label': t('messageList'), children: [
            h('thead', { children: h('tr', { children: [
              h('th', { children: h('input', { type: 'checkbox', 'aria-label': t('selectAll'), disabled: disabled || !list.items.length, checked: list.items.length > 0 && selectedIds.length === list.items.length, onChange: e => setChecked(e.target.checked ? list.items.map(m => m.id) : []) }) }),
              h('th', { children: h('span', { 'aria-label': t('starColumn'), children: icon('starred') }) }), h('th', { children: t('sender') }), h('th', { children: t('subject') }), h('th', { children: t('date') })
            ] }) }),
            h('tbody', { children: list.items.map(m => h('tr', {
              'aria-label': t('openMessage', m.id), 'data-unread': m.unread, 'data-selected': selected?.id === m.id, tabIndex: 0,
              onClick: e => { if (!e.target?.closest?.('button,input')) void open(m); },
              onKeyDown: e => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void open(m); } },
              children: [
                h('td', { children: h('input', { type: 'checkbox', 'aria-label': t('selectMessage', m.id), checked: selectedIds.includes(m.id), disabled, onClick: e => e.stopPropagation(), onKeyDown: e => e.stopPropagation(), onChange: e => setChecked(old => e.target.checked ? [...new Set([...old, m.id])] : old.filter(id => id !== m.id)) }) }),
                h('td', { children: h('button', { type: 'button', 'aria-label': t('starMessage', m.id), className: 'mr-star', 'aria-pressed': m.starred, disabled: disabled || listBusy || moreBusy, title: m.starred ? t('unstar') : t('star'), onClick: e => { e.stopPropagation(); void changeFlags([m.id], 'starred', !m.starred); }, onKeyDown: e => e.stopPropagation(), children: icon('starred') }) }),
                h('td', { title: m.address, children: m.sender || m.address }), h('td', { title: m.subject, children: m.subject || t('noSubject') }), h('td', { title: dateText(m.date, locale), children: compactDate(m.date, locale) })
              ]
            }, m.id)) })
          ] }),
          (moreBusy || moreError) && h('div', { className: 'mr-more-status', role: 'status', children: moreError ? [renderMessage(moreError, t, locale), button(t('retryMore'), () => { void loadMore(true); }, disabled)] : t('loading') }),
          !list.items.length && h('div', { className: 'mr-empty', children: listBusy || moreBusy || (list.total > 0 && !list.endReached && !moreError) ? t('loading') : moreError ? t('retryRemaining') : account?.configured ? t('noMail') : t('setupFirst') })
        ] }),
        results.length > 0 && h('div', { className: 'mr-results', role: 'status', children: results.map(r => h('div', { children: `${r.id} · ${r.ok ? t('success') : t('failedResult', resultError(r.error, t, locale))}` }, r.id)) })
      ] }),
      h('article', {
        className: 'mr-reader', 'aria-label': t('messageDetails'), 'aria-hidden': !readerOpen, inert: !readerOpen,
        onTransitionEnd: finishReaderClose,
        onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeDetail(); } },
        children: selected && h('div', { className: 'mr-reader-card', children: [
          readerOpen && h('div', { className: 'mr-splitter', role: 'separator', 'aria-label': t('resizeDetails'), 'aria-orientation': 'vertical', 'aria-valuenow': Math.round(readerShare * 100), 'aria-valuemin': Math.round(readerBounds().min * 100), 'aria-valuemax': Math.round(readerBounds().max * 100), tabIndex: 0, title: t('resizeTip'), onPointerDown: startResize, onPointerMove: moveResize, onPointerUp: stopResize, onPointerCancel: stopResize, onLostPointerCapture: stopResize, onKeyDown: resizeKey, onDoubleClick: () => { if (live() && readerOpenRef.current) setShare(.46); } }),
          h('header', { className: 'mr-reader-header', children: [
            h('strong', { children: t('messageDetails') }),
            button(t('closeDetails'), closeDetail, false, icon('close'))
          ] }),
          h('div', { className: 'mr-reader-scroll', children: [
            h('h2', { children: selected.subject || t('noSubject') }),
            h('div', { className: 'mr-sender', children: [
              h('span', { className: 'mr-avatar', 'aria-hidden': true, children: Array.from(selected.sender || selected.address || t('avatarFallback'))[0] }),
              h('div', { children: [
                h('strong', { children: selected.sender || selected.address }),
                h('div', { className: 'mr-muted', children: selected.address ? `<${selected.address}>` : '' }),
                h('div', { className: 'mr-muted', children: t('recipient', selected.recipient || t('recipientUnknown')) })
              ] })
            ] }),
            h('p', { className: 'mr-muted', children: t('currentAccount', account?.email || '', dateText(selected.date, locale)) }),
            h('div', { className: 'mr-reader-actions', children: [
              h('span', { className: 'mr-muted', children: selected.unread ? t('unread') : t('read') }),
              button(t('markUnreadDetails'), () => { if (readerOpenRef.current) void changeFlags([selected.id], 'seen', false); }, disabled || moreBusy, t('markUnread'))
            ] }),
            h('p', { className: 'mr-muted', children: t('sandboxNotice') }),
            h('section', { className: 'mr-body', 'aria-label': t('bodyContent'), children:
              bodyError ? h('div', { role: 'alert', children: [renderMessage(bodyError, t, locale), button(t('retryBody'), () => open(selected), saving)] }) : !detail ? h('p', { children: t('loadingBody') }) : [
                // Retain the strict CSP and empty sandbox; no email-supplied CSS or scripts.
                h('div', { children: detail.body.html ? h(ThemedHtmlBody, { t, html: detail.body.html, onRendered: () => rendered(detail.message, detail.token), onError: () => { if (live() && readerOpenRef.current && detail.token === bodyToken.current) setBodyError(uiMessage('renderFailed')); } }, detail.token) : h(PlainBody, { t, text: detail.body.text, onRendered: () => rendered(detail.message, detail.token) }, detail.token) }),
                readState === 'failed' && h('div', { role: 'alert', children: [t('readSyncFailed'), button(t('retryReadSync'), () => { if (live() && readerOpenRef.current && detail.token === bodyToken.current) { setReadState('syncing'); void changeFlags([detail.message.id], 'seen', true, detail.token); } }, disabled || moreBusy)] }),
                readState === 'waiting' && h('p', { className: 'mr-muted', children: t('waitingReadSync') }),
                readState === 'syncing' && h('p', { className: 'mr-muted', children: t('syncingRead') }),
                ...(detail.body.links || []).map((link, index) => /^https?:\/\//i.test(link.url) && button(t('openLink', index), () => external(link, detail), saving, `↗ ${link.label || link.url}`)),
                (detail.body.attachments || []).length > 0 && h('section', { className: 'mr-attachments', 'aria-label': t('attachments'), children: [
                  h('h3', { children: t('attachments') }),
                  ...(detail.body.attachments || []).map(attachment => h('div', { className: 'mr-attachment', children: [
                    icon('attachment'),
                    button(t('downloadAttachment', attachment.id), () => download(attachment, detail), Boolean(downloading) || saving, `${downloading === attachment.id ? t('downloading') : '↓'} ${attachment.name} (${attachment.size ?? '?'} bytes)`)
                  ] }, attachment.id))
                ] })
              ]
            })
          ] })
        ] })
      })
    ] }),
    h('footer', { className: 'mr-footer', children: t('footer', list.last_refresh ? dateText(list.last_refresh, locale) : t('notRefreshed')) })
  ] });
}

export default {
  id: 'mail-reader', name: 'Mail Reader', version: '0.1.6',
  register(ctx) {
    // Follow the desktop locale on first run (Chinese only for zh-*); an explicit choice always wins.
    const saved = ctx.storage?.get('language', null);
    const detected = /^zh/i.test(String(typeof navigator !== 'undefined' && navigator?.language || '')) ? 'zh-CN' : 'en';
    const initial = saved === 'zh-CN' || saved === 'en' ? saved : detected;
    const value = atom(initial);

    const nav = locale => ({ id: 'mail-nav', area: SIDEBAR_NAV_AREA, data: { path: '/mail-reader', label: translator(locale)('mail'), codicon: 'mail' } });
    const language = { value, set(locale) {
      if ((locale !== 'en' && locale !== 'zh-CN') || locale === value.get()) return;
      ctx.storage?.set('language', locale);
      value.set(locale);
      ctx.register(nav(locale));
    } };
    ctx.registerMany([
      { id: 'mail-page', area: ROUTES_AREA, data: { path: '/mail-reader' }, render: () => h(MailPage, { ctx, language }) },
      nav(initial),
    ]);

  }
};
