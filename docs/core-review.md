# 邮件 Python 核心只读审查

审查日期：2026-10-28。范围：`mail_reader/*.py`、`tests/test_core.py`、`test_cache.py`、`test_imap.py`、`test_credentials.py`；依据为设计需求及 `docs/core-interface.md`。

## 结论

- **需求符合性：部分符合，尚不能通过安全/协议验收。** 手动刷新、全 INBOX 搜索、不自动收信、离线缓存、profile/账号缓存分区、DPAPI、目标 flag 修改等已有实现；但存在账号切换后旧请求串到新账号、状态回读错误关联、合法 IMAP 返回顺序不兼容、损坏附件被成功交付等问题。
- **代码质量：边界划分清楚，但真实协议与恶意输入覆盖不足。** SQLite 参数化与事务、错误脱敏、HTML 无属性白名单、BODY.PEEK、TLS 默认校验等方向正确；协议处理过度依赖跨记录正则和固定响应顺序，现有模拟遗漏关键情况。
- **关键问题：0 项；重要问题：5 项；次要问题不单列。** 本报告不因风格、命名或未证实的风险堆建议。第 4 项依赖异常/不一致的服务器响应；其余均由合法调用或可控邮件内容触发。
- 仅写本报告；未修改核心/测试，未安装依赖，未连接真实邮箱，未读取任何实际凭证。合成实验使用 scratch 临时 SQLite、内存凭证替身和本地 `socketpair`，实际调用本机 Python 3.14.9 的 imaplib。没有重复全量测试，也不把父任务的通过数当成本次实测结果。

## 重要问题

### 1. 旧账号邮件标识可操作新账号的同号邮件

**位置：** `service.py:68–78, 86–89, 133–143, 146–161, 178–183`；接口 `core-interface.md:36`。

邮件标识只有 `UIDVALIDITY:UID`。`save_account()` 改变当前凭证后，后续请求重新获取当前账号，`_check()` 却只验证 UIDVALIDITY。UIDVALIDITY 不承诺跨账号唯一。缓存以 account 分区是正确的，但不能保护请求语义。

**合成复现：** 使用内存 CredentialStore 替身及两个均返回 validity `77`、UID `1` 的 FakeClient：

1. 保存 A 账号，刷新取得旧行 `77:1`。
2. 切换保存 B 账号，不刷新；继续提交 A 页面持有的 `77:1`。
3. 调用 `body('77:1')` 与 `flags(['77:1'], 'seen', True)`。

**实测：** body 返回 B 的正文；flags 返回 `ok: true`，FakeClient 捕获到实际修改对象为 B 的 UID 1。与是否清空 A 缓存无关，B 甚至不需要先刷新。

**影响：** 旧界面、并发页面或切换账号前排队的用户请求可能展示/下载另一账号邮件，或者给错误邮件改已读/星标。设计需求第 75、87、119 行要求账号隔离。当前实现符合精确接口的 id 格式，说明这里同时是**接口设计缺口**，不能仅修数据库。

**修复方向：** 请求必须绑定不可混淆的账号上下文/账号代次，并在锁内核验；切换账号后拒绝旧上下文。需同步修订接线契约与调用方。仅清缓存或只比较 UIDVALIDITY 不足以解决。

**测试缺口：** `test_core.py:60–62` 只验证切换后列表为空，未向新账号提交旧 id。

### 2. FLAGS 回读混合不同 FETCH 记录，可错误报告同步成功

**位置：** `imap_client.py:79–89, 186–192, 294–305`。

`set_flag()` 把全部 FETCH 响应通过 `_wire()` 拼接，然后 `_flags()` 分别取“第一个 UID”和“第一个 FLAGS”。两者不必属于同一条 FETCH。服务器可在目标响应前返回另一封邮件的 unsolicited FLAGS 更新，该更新可以没有 UID。

**最小复现，不需连接：**

```python
from mail_reader.imap_client import _wire, _flags
records = [
    b'2 (FLAGS (\\Seen))',       # 另一封邮件的 unsolicited 更新
    b'1 (UID 1 FLAGS ())',       # 目标 UID 1 实际仍未读
]
print(_flags(_wire(records), '1'))
# {'unread': False, 'starred': False} —— 错把其他邮件的 Seen 当作 UID 1
```

**实测：** 本地 socketpair 服务端实际发送：

```text
* 2 FETCH (FLAGS (\Seen))
* 1 FETCH (UID 1 FLAGS ())
<tag> OK fetch
```

`IMAPClient.set_flag(1, 'seen', True)` 返回 `{'unread': False, 'starred': False}`，没有抛 `SYNC_FAILED`；目标响应明确是 `FLAGS ()`。服务层随后会确认成功并更新本地缓存。

**影响：** 直接违反“成功写回后重新读取服务器状态再确认成功”（设计第 81–83 行、接口第 40 行）。这不是仅仅调用了 FETCH 就能证明回读正确。

**修复方向：** 逐条重建 FETCH 记录，严格把 UID 和 FLAGS 绑定到同一记录，只用目标 UID 的完整回读确认；不要在拼接的响应串上独立找第一个匹配。

**测试缺口：** `test_imap.py:105–113` 的回读只含单条完整记录，未覆盖 unsolicited FETCH 或多个 UID。

### 3. 合法的 UID/FLAGS 位于 literal 之后时，列表和正文被拒绝

**位置：** `imap_client.py:277–291, 322–329`。

代码只检查 imaplib 返回的 literal tuple 的 `prefix`。FETCH 数据项不应被假定必须按请求顺序返回；UID 或 FLAGS 可以出现在 literal 后的 trailer 中。imaplib 将 trailer 作为后续 bytes 元素提供，而这里忽略它。

**复现输入（由本地 socketpair 真正交给 imaplib 解析）：**

```text
* 1 FETCH (BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {N}
<完整 N 字节邮件头> UID 1 FLAGS ())
<tag> OK fetch
```

正文同理：

```text
* 1 FETCH (BODY[1]<0> {4}
body UID 1)
<tag> OK fetch
```

**实测：** `metadata([1])` 抛 `MESSAGE_INVALID / 服务器返回了不匹配的邮件标识。`；`body(1)` 抛 `MESSAGE_INVALID / 服务器返回了不匹配的内容。`。响应使用正确 UID、section 和 literal 长度，没有错配内容。

**影响：** 刷新、搜索元数据、打开正文和下载附件可能因服务端返回项顺序而失败。不能据现有 Transport 模拟宣称真实提供商已兼容；本次也未确认 163/126 实际采用何种顺序。

**修复方向：** 建立保留响应记录边界的 FETCH 解析，将 prefix/literal/trailer 归并到同一记录后核验身份和 FLAGS。可与第 2 项共用正确的记录解析层，但验收用例需分别保留。

**测试缺口：** `test_imap.py:35–40` 始终把 UID、FLAGS 放在 literal 前；现有 RealIMAPWireTests 只验证登录、ID、搜索，未验证 FETCH。

### 4. 单体附件长度不一致仍被成功交付

**位置：** `imap_client.py:316–335, 354–359`；后续落盘 `service.py:183–194`。

`_part()` 校验上限，但未验证拿到完整传输内容。当 BODYSTRUCTURE 声明单体附件 100 字节，而 BODY 返回 3 字节时，只要 UID/section 正确就成功返回。

**最小合成复现：** 为一个 `IMAPClient` 注入以下 transport（无需进入连接上下文）：

```python
class TruncatedTransport:
    def uid(self, command, *args):
        if 'BODYSTRUCTURE' in args[1]:
            return 'OK', [b'1 (UID 1 BODYSTRUCTURE ("APPLICATION" "OCTET-STREAM" ("NAME" "data.bin") NIL NIL "7BIT" 100 NIL ("ATTACHMENT" ("FILENAME" "data.bin"))))']
        return 'OK', [(b'1 (UID 1 BODY[1]<0> {3}', b'abc'), b')']

# c = IMAPClient('synthetic@163.com', 'synthetic-only')
# c.transport = TruncatedTransport()
# c.attachment(1, '1') 返回 {'data': b'abc', 'name': 'data.bin'}
```

**实测：** advertised `100`、returned `3`，`abc` 被接受。通过服务层会作为成功下载写入文件；未发现调用方能够辨认内容不完整。

**影响与边界：** 正常、合规且稳定的服务器通常不应这样回复；本项针对截断/不一致/异常服务器数据的静默损坏，不把模拟响应误称为已知网易故障。设计第 118 行要求附件内容正确，目前只做了大小上限和身份核验。

**修复方向：** 对有精确 BODYSTRUCTURE octet 长度的单体部件验证完整 encoded payload 长度，再解码并检查限制；如要分段获取，显式累计到完整长度后才交付。multipart 的聚合 size 不是整个 MIME body 的精确长度，不能机械套用同一比较。

**测试缺口：** `test_imap.py:18,35,40,118–120` 当前附件默认 size 是 20，但假 transport 只返回 8 字节 base64（解码 4 字节），测试反而默认接受长度不一致。

### 5. HTML 净化存在二次复杂度，低于正文上限的输入可长时间占用账号锁

**位置：** `parsing.py:90–103, 112–120`；调用锁 `service.py:24–29, 132–143`。

`if tag in self.opened` 对打开标签列表做线性查找。大量未闭合 `<div>` 后接同量不存在的 `</span>`，每次结束标签均扫描全部 opened，产生 O(n²) 处理。2 MiB 字节限制不限制节点数、嵌套或此类总工作量。

**复现：**

```python
from time import perf_counter
from mail_reader.parsing import sanitize_html
n = 16000
payload = '<div>' * n + '</span>' * n
start = perf_counter()
sanitize_html(payload)
print(len(payload), perf_counter() - start)
```

**实测（同次 probe，秒数会受机器负载影响）：**

| n | 输入字节 | 耗时秒 |
|---:|---:|---:|
| 2,000 | 24,000 | 0.0262 |
| 4,000 | 48,000 | 0.0912 |
| 8,000 | 96,000 | 0.3379 |
| 16,000 | 192,000 | 1.2705 |
| 32,000 | 384,000 | 10.4112 |

**影响：** 一封被打开的恶意 HTML 邮件即可消耗 CPU，并在持有当前 profile 的 service 锁时阻塞列表、状态修改和设置操作；攻击无需突破无属性白名单。并未运行接近 2 MiB 的更大样本，也不虚报其耗时。

**修复方向：** 限制节点数/嵌套深度，并采用有界或近线性的闭合处理；超限以脱敏业务错误终止。保留当前拒绝活动标签/属性的安全策略。

## 需求覆盖与已有安全边界

以下为本次代码核查结果，不等于真实邮箱验收：

| 项目 | 结论与依据 |
|---|---|
| 仅手动发现新邮件 | `refresh()` 才 SEARCH ALL；remote 翻页只请求已知 UID。初始化、account、默认 messages 不联网。 |
| 全 INBOX 发件人/标题搜索 | 固定 SELECT INBOX，UTF-8 同步 literal 构建 OR FROM / SUBJECT，失败不冒充本地搜索。 |
| UIDVALIDITY | 每次新连接 SELECT 后获取并验证，变化时清 messages/opened_bodies；联网旧 id 拒绝。离线已缓存正文不联网核验，符合接口明确约定，不作为缺陷。跨账号 token 问题见第 1 项。 |
| flags 目标最小修改 | 仅 seen/starred，使用 +/-FLAGS.SILENT，不设置删除或覆盖其他 flags；逐封结果和失败 null 状态符合接口。回读身份关联不正确，见第 2 项。 |
| HTML | 无属性严格白名单；img、script、form、SVG、style 等不能保留为活动内容；links 单列。未找到可复现的脚本执行或自动外连路径。仍须前端 sandbox/CSP，不能用核心审查替代 UI 验证。资源消耗问题见第 5 项。 |
| 附件 | 点击才请求附件部件，随机临时文件不直接使用远端路径，下载文件名去路径/非法字符/常见保留名，不自动执行；身份和大小上限有检查。完整性缺口见第 4 项。multipart attachment 已阻止子节点作为正文，未将其重复列为未修复问题。 |
| DPAPI | 当前用户 DPAPI、UI forbidden、正确释放 LocalFree；整体凭证先加密再临时落盘并原子替换，无明文回退。本次只审查实现和合成测试源码，未访问现有 credentials.bin，也未独立重跑 DPAPI。 |
| 日志/错误 | `_BoundedIMAP._log/_mesg` 均禁用；网络原始异常不直接返回。父任务已修的日志问题、RFC2231 解码未重复报告。 |
| 缓存/profile | SQL 参数化，缓存主键含 account，根目录来自 home；UIDVALIDITY 清关联及刷新事务有实现。账号请求层隔离仍不足。 |

## 尚未验证与交付限制

- 163 和 126 均未真实连接：客户端 ID 限制、中文搜索、flags 与网页实际状态、历史范围、真实 MIME/附件均必须各自验收，不得由模拟通过代替。
- 本次不覆盖前端“正文挂载成功才标已读”、iframe/CSP、下载系统接口、账号切换后的 UI 失效策略等。
- 设计要求阅读区显示收件人（设计第 33 行），但精确核心接口没有收件人字段，metadata 也未 FETCH To。这是需与接口/前端共同确认的需求覆盖缺口，本报告不在核心五项已复现错误之外再冒充独立故障。
- 合成 probe 保留在 `C:/Users/dell/AppData/Local/hermes/cache/scratch/mail_core_review_probe.py`，可在项目目录执行 `python -B C:/Users/dell/AppData/Local/hermes/cache/scratch/mail_core_review_probe.py` 重现本次结果；scratch 不是长期验收用例，关键输入与输出已写入本报告。probe 不读取真实凭证，不访问公网，临时数据库自动清理。
