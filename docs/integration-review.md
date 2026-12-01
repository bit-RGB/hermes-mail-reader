# 集成复核：前端 / REST API / 安装器

日期：2026-10-28
范围：`plugin/desktop/plugin.js`、`plugin/dashboard/plugin_api.py`、`scripts/install.py`、`tests/`（前端、API、安装器部分）。核心 `mail_reader/` 由另一代理修复中，本次不重复审查。
方式：只读审查；未修改任何代码；未触碰真实邮箱、凭证或本机 Hermes 安装配置；全部验证使用合成 fixture / 临时目录。Node 前端测试与真实浏览器 smoke 均使用 SDK/REST fixture，非真实 SDK 与网关；实际插件加载、侧边栏入口、原生另存窗口仍由父代理验证（与 `verification.md` 的"尚未执行"清单一致）。

## 结论

1. **Spec 符合：符合。** 设计文档（`docs/superpowers/specs/2026-10-28-mail-reader-design.md`）第一版需求逐条有实现且有测试覆盖：手动收信（初始化仅 `GET /account`+`GET /messages`，无轮询、无 socket、无定时器——`plugin.js` 中无 `setInterval/setTimeout/ctx.socket/useQuery`）；正文成功显示后才标已读，失败明确提示并可重试；批量逐封成功/失败、`null` 不覆盖已确认状态；服务器搜索失败不退化本地搜索；复选框/星标不打开正文；断网看缓存；保存账号后提示手动刷新且不自动收信；授权码仅设置页输入、DPAPI 说明与"缓存未加密"告知文案准确；"更换账号后旧缓存按账号隔离保留"文案已就位且旧"清空缓存"措辞已移除；收件人 `selected.recipient` 显示；无硬编码黑白色（仅主题变量与 `background:inherit`）；公开 id 按不透明字符串处理（`encodeURIComponent` 整体编码、不解析、新 `16hex:UIDVALIDITY:UID` 格式 ≤38 与 API 校验一致）。
2. **代码质量：良好。** 前端 scope 竞态防护（keyed remount + `live()` 双保险）完整且有针对性测试；API 层无日志语句、固定错误文案不回显输入、32 KiB 载荷硬限、每请求 `get_hermes_home()` 实现 profile 隔离、阻塞调用全部线程池；安装器默认 dry-run、只写当前 home、注释/其他插件保留、TOCTOU 双检、备份+回滚、回读校验，均有测试锁定。

## 逐项核对

| 项 | 结果 |
|---|---|
| `registerMany` | 真实 SDK 导出（官方 SDK 文档 PluginContext 定义），用于 ROUTES_AREA+SIDEBAR_NAV_AREA，用法与文档示例一致 |
| `gatewayActivationEpoch` | 真实命名导出；在 MailPage 渲染时捕获并用于 key 与 `live()`，符合文档"捕获后在变更/发布前校验"的模式；epoch 变化使在途请求失效有测试覆盖 |
| scope 竞态 | profile/gateway 变化 → key 变化 → 整棵 MailScope 重挂载（密码、正文、选择全部丢弃）；epoch-only 变化 → `live()` 失败关闭。20/20 Node 测试通过（含"gateway activation change without profile change invalidates pending body"、"scope change clears password/detail"） |
| 密码不日志/不回显 | 前端：`type=password`、发送后立即清空、`errorText()` 只取 `detail.message` 不渲染请求体/传输错误；测试断言合成 secret 与原始错误文本均不出现在 UI、关闭设置即清空。API：文件内无任何日志/print 调用，400/413 为固定文案，测试断言响应不含 secret。核心 DPAPI 部分属另一代理范围 |
| 手动未读 / iframe 成功后已读 | 显式"标为未读"按 bodyToken 抑制随后到达的 iframe onLoad 自动已读（`manualUnread/seenAttempt` 双令牌）；仅 `onLoad`/纯文本挂载触发自动已读，`onError` 不标已读；body.id 不匹配不标已读；失败显示"已读同步失败"+重试按钮。均有测试 |
| flags 逐封 | `POST /flags` 每 id 返回 `{id,ok,unread,starred,error?}`；前端逐封展示成功/失败，缺失 id 记失败，`null` 保留原状态不覆盖；批量 1–100 封、id ≤38 在 API 层校验 |
| 下载 capture 原生接口 | `captureGatewayFileDownload()` 在显式点击处理器内、REST 读取之前同步调用（SDK 文档要求顺序），成功后 `save(file.path, file.name)` 使用后端返回的绝对路径；capture 抛错时不发附件请求且可恢复；跨 scope 的在途下载不保存 |
| REST 接线 | 前端 8 类调用与 API 路由一一对应；`test_api` 8/8 通过（含新 `16hex:UIDVALIDITY:UID` 经 body/flags 往返、换账号后旧 id 返回 `STALE_ACCOUNT`）；`test_install` 5/5 通过 |
| 安装器 profile 范围与保留配置 | 只写 `<home>/plugins/mail-reader`、`<home>/desktop-plugins/mail-reader`、`<home>/config.yaml`（+备份目录）；测试断言不写 home 上级目录、保留注释与其他插件、重复安装不重复启用、不触碰 `mail-reader/` 数据目录；回读校验 enabled/disabled 与文件字节 |
| 文档覆盖 | README 安装/配置/隐私/停用说明与设计一致；`docs/verification.md` 已建立并如实区分"已通过"与"尚未执行"（真实 SDK 挂载、163/126 实测、真实网络故障场景） |

## 可复现的重要问题

1.（低）epoch-only 变化后页面静默失能。复现：SDK 规定 epoch 在每次 active route selection（含同 profile 源切换）时递增，而 `MailPage` 仅订阅 profile/gateway 两个 atom，epoch 是普通读取。若 epoch 递增且两 atom 不变、页面未重挂载，`live()` 恒为 false（隔离复现：guard 表达式从 true 翻转为 false），此后打开/刷新/星标/下载/设置全部静默 no-op，无任何提示，需离开页面再进入恢复。此为遵循 SDK 文档模式的行为且失败关闭（不会写错 scope、不会发布旧 UI），无数据风险；若桌面应用在路由重选/源切换时重新渲染路由内容，则本问题不成立。请父代理在真实桌面加载时顺带确认：停留在邮件页触发同 profile 源切换后页面是否仍响应。
2.（轻微）外部链接 `ctx.os.openExternal(link.url)` 未对 `false` 返回分支。SDK 文档明确该门在能力不可用（旧桌面 shell、纯浏览器）时 resolve `false` 而非抛错，要求按结果分支；当前点击在此类环境下静默无效。
3.（已解决）`README.md` 与 `docs/core-report.md` 引用的 `docs/verification.md` 在审查开始时不存在，审查期间由并行代理补建，内容如实标注未验证项，引用现已有效。

## 边界声明

- Node 前端测试（20/20 通过）与浏览器 smoke（12 项通过）中的 SDK/REST/下载均为 fixture；这不等同于真实 Hermes SDK 挂载验证，也不等同于真实网关下的 profile 作用域验证。
- 163/126 真实账号验收尚未执行，已在 `verification.md` 列为未验证；本审查不因此否定代码完成度——自动回归、接线契约与安全边界的实现均已就位并有测试锁定。
- 本审查未运行核心 IMAP/凭证/缓存测试（属另一代理范围），仅运行了范围内验证：`node --test tests/frontend.test.mjs`（20 通过）、`node --check plugin/desktop/plugin.js`（通过）、`unittest discover -s tests -p test_api.py`（8 通过）、`-p test_install.py`（5 通过）。
