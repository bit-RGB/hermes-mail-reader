# 多账号独立代码审查

## 结论

暂不建议按设计验收通过：发现 1 项 Important、1 项 Minor；未发现有证据的 Critical。现有合成测试通过，但不能覆盖下述两个问题。

本次由当前会话指定的 gpt-6.1-sol-900k 独立完成，没有调用其他模型或子代理。未修改源码、测试、安装产物或 Hermes 配置，未安装依赖、未提交或执行 Git 操作。报告是唯一主动写入的项目文件。测试仅在临时目录生成并清理合成账号/缓存；Python 使用 -B 禁止生成字节码。未读取真实用户 mail-reader 数据或凭证，也未连接真实邮箱。

## 审查依据与范围

实际完整阅读：

- docs/superpowers/specs/2026-10-29-mail-reader-multi-account-design.md
- mail_reader/credentials.py
- mail_reader/service.py
- plugin/dashboard/plugin_api.py
- plugin/desktop/plugin.js
- tests/test_multi_accounts.py
- tests/frontend-accounts.test.mjs

为确认缓存与测试行为，另阅读 mail_reader/cache.py、tests/frontend-harness.mjs、tests/test_core.py、tests/test_review_regressions.py 及 mail_reader/imap_client.py 的账号校验部分。通过 Python difflib 实际比较上述四个实现文件与 C:/Users/dell/AppData/Local/hermes/cache/scratch/mail-reader-014-baseline 中的对应文件；未把基线当作正确性证明。

检查重点为正确性、安全、异步作用域、账号缓存隔离、旧单账号迁移、就地菜单与内联设置。不进行安装验收。

## 发现

### I-1 · Important：省略 account_id 仍可绕过账号绑定，旧请求会使用切换后的账号

位置：

- plugin/dashboard/plugin_api.py:74–75：缺少 account_id 返回空参数，不拒绝请求。
- plugin/dashboard/plugin_api.py:111–124：messages、search 的 account_id 默认 None；refresh 同样允许空请求对象。
- mail_reader/service.py:48–57：只有 account_id 非 None 才验证与当前账号的一致性。
- mail_reader/service.py:118–158：messages、refresh、search 默认 account_id=None，最终读取当前账号。

违反设计第 38 行：收信、搜索等请求应绑定账号标识并在锁内校验，旧账号请求不得切换后作用于新账号。profile 锁保证串行执行，但不能恢复请求缺失的账号意图。

复现条件：同一 profile 已添加 A、B；旧页面/旧版本客户端在 A 上形成未携带 account_id 的请求，另一个页面切换为 B；该旧请求随后执行。无须访问其他 profile，也无须知道 B 的邮件 ID。

实际复现：复用 MultiAccountAPITests 的临时 home、FastAPI TestClient 与 FakeClient，保存合成 A=first-unit@163.com、B=second-unit@126.com，选择 B，再发送未绑定请求。额外包装 client_factory，仅记录合成连接账号：

    UNSCOPED_MESSAGES 200
    UNSCOPED_REFRESH 200 connections= ['second-unit@126.com'] tags= ['70a2478a5d181f48']
    UNSCOPED_SEARCH 200 connections= ['second-unit@126.com', 'second-unit@126.com']
    EXPLICIT_OLD_SCOPE 409 STALE_ACCOUNT

即 POST /refresh 的 {} 被接受，并针对 B 执行；GET /search?q=old-tab-query 同样针对 B 搜索。对照组显式携带 A 的 account_id 则正确返回 409。复现没有真实网络请求。

影响：旧的未绑定刷新/搜索能够连接新账号并返回其结果；未绑定列表也能读取当前账号缓存。旧前端未必具备本轮 revision 防护，不能仅靠新前端总是传参来实现服务端约束。这不是跨用户鉴权漏洞，正文/附件/flags 的邮件 ID 还另有账号校验，不能据此声称可以任意修改 B 的同 UID 邮件。

相对基线：未绑定调用属于旧接口行为；本轮新增了选择账号和可选作用域校验，却保留了该绕过路径。旧单账号凭证格式兼容与继续接受多账号未绑定收信请求是不同要求。

建议：在 REST 边界强制配置后邮件请求携带合法 account_id，服务端在 profile 锁内校验；未配置账号的空缓存读取如需兼容，应限定为不可能连接/返回后来配置账号的数据。若明确保留旧客户端，应设计可验证的兼容边界，而不是在多账号状态下隐式使用当前账号。增加省略字段与选择交错的回归；当前 tests/test_multi_accounts.py:195–205 仅验证错误标识与显式 null，没有测试省略字段。

### M-1 · Minor：账号菜单自身滚动也会关闭菜单

位置：

- plugin/desktop/plugin.js:41：菜单设置 overflow:auto。
- plugin/desktop/plugin.js:402–404：菜单高度受可用空间及 280px 上限约束。
- plugin/desktop/plugin.js:425、430–433：dismiss 无条件关闭；window 的 scroll 监听使用 capture=true，没有排除来自菜单内部的事件。

复现条件：账号足够多、菜单出现滚动条，或宿主面板高度较短。展开账号菜单，在菜单内部滚轮/拖动滚动条，产生 scroll 事件。元素 scroll 虽然不冒泡，仍经过祖先捕获阶段；window 捕获监听会关闭菜单，用户难以滚动后选择下方账号。

实际复现：以现有 frontend-harness 挂载真实插件组件，挂载后注入只记录监听器的内存 window/document；展开菜单，令菜单 ref 指向测试节点，然后调用插件真实注册的 scroll 捕获回调，event.target 指向菜单节点。输出：

    MENU_BEFORE_SCROLL 1 WINDOW_SCROLL_CAPTURE true
    MENU_AFTER_INTERNAL_SCROLL 0

这是事件处理逻辑复现，不是真实浏览器布局测量；没有修改前端源码或测试文件。

建议：保留外部页面滚动/resize 的定位失效处理，但在 scroll 回调中排除 accountMenuRef 内部的滚动目标。补充菜单有溢出时的内部滚动回归。tests/frontend-accounts.test.mjs:33–42 目前只覆盖展开、高亮及 Escape；Node harness 默认没有浏览器 document，因此不会执行该监听器分支。

## 已验证内容

### 实际运行结果

1. PYTHONDONTWRITEBYTECODE=1 python -B -m unittest discover -s tests -p test_multi_accounts.py -v

   Ran 16 tests；OK。

   覆盖公开响应无授权码、添加不切换且不联网、首次添加、重复添加不覆盖、旧单账号 blob 读取不重写及后续添加迁移、旧 save 保留其他账号、非法选择、同 UID 的账号缓存/正文隔离、显式旧作用域请求拒绝、原子替换失败、DPAPI protect 失败、损坏集合拒绝、profile 隔离与重启持久化、REST 添加/选择读回。

2. node --test tests/frontend-accounts.test.mjs

   tests 14；pass 14；fail 0。

   覆盖就地菜单排他高亮、选择后读回/缓存/一次刷新、重复选择不联网、内联添加不切换或刷新、重复添加清空授权码、迟到正文不展示/不自动已读、旧 iframe 与行事件无请求、旧附件不另存、旧搜索不覆盖、切换失败关闭数据路径、切换互斥、启动身份门控、离线保留所选账号缓存、星标列 CSS。

3. node --test tests/frontend*.test.mjs

   tests 123；pass 123；fail 0。

   包含入口、作用域竞态、续载、拖动、主题、表头、正文 CSP/sandbox、附件及账号设置等现有合成回归。该执行数含聚合测试文件重复引入的用例，不代表 123 个互不重复场景；不能与单独的 14 项相加计算独立覆盖率。

4. 上述 I-1 与 M-1 的额外复现均通过命令行内存脚本执行，实际结果如各发现所列；未落地新增脚本或修改测试。

### 静态核对中未发现新增问题的部分

- CredentialStore 在 DPAPI.protect 成功之后才创建临时文件；写入的是密文，flush/fsync 后 os.replace；失败不回退明文。错误不回显底层异常或授权码。
- 旧单账号 blob 在 registry() 中转换为内存集合，正常读取不写回；add/save 等成功变更才写新集合。保留原 email 字符串，有助于保持现有 SQLite 以原邮箱字符串为键的缓存身份。
- 新增入口 add 对账号标识去重，不替换原授权码；保留的旧 PUT /account 则仍有显式更新授权码的兼容语义（credentials.py:118–130，tests/test_multi_accounts.py:73–79），不能将 add 的去重保证泛化为所有旧接口都拒绝更新。
- MailService 使用按规范化 profile root 共享的 RLock；公开账号操作、收信及邮件操作方法在锁内执行，显式 account_id 校验也处于同一锁内。这里只确认进程内锁，不推断跨进程串行保证。
- 缓存 SQL 使用 account 参数隔离；正文/附件/flags 的邮件标识包含账号 tag，并核对当前账号。现有合成测试确认不同账号的相同 UID 不混用。
- 前端 selectAccount 先递增 revision、清理旧正文/列表/搜索/续载状态，然后选择并读取 /account 确认，再读取选中账号缓存与刷新；切换旧回调通过 revision/token 失效。
- 添加账号使用页面内 section 与输入框，没有新窗口或 dialog；成功和服务端错误路径清空授权码，已有账号添加不自动刷新。首次添加保持提示重新进入页面收信的行为。
- 星标第二列取消 ellipsis 并增加宽度，发件人/标题列的省略样式保持。仅确认源码与 CSS 回归，不声称实际屏幕的小点已验证消失。

## 验证局限与未执行项

- 未运行真实浏览器、桌面 SDK/REST 集成或提供商实测；菜单布局、滚动实际手感、星标像素裁切、字体/缩放、宿主主题视觉不能由 Node harness 证明。
- 额外菜单复现只模拟浏览器事件监听与真实回调，不替代浏览器捕获/焦点/定位端到端测试。
- 当前账号测试对迟到正文、搜索、下载和旧行/iframe 回调有直接覆盖；没有在本次新增专门的“账号切换后旧 flags 响应/旧续载响应才返回”的测试文件。对应防护做了代码路径审查，通用作用域/续载合成回归通过，但不等于这些账号交错均被穷举。
- 未验证跨进程并发、掉电/文件系统故障全矩阵、真实凭证的迁移或真实邮箱 UIDVALIDITY 变化；没有读取任何真实账号来补足这些验证。
- 未运行安装器、未安装到当前或其他 profile、未检查真实启用状态或重启宿主。这些不在本次只读审查授权范围内。
- 未发现 Critical 的含义是本次已读代码与已执行合成验证未给出足够证据，不是不存在其他缺陷的保证。
