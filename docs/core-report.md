# Python 核心开发与接线记录

- 核心实现：`mail_reader/`；精确调用签名见 `core-interface.md`。
- 初始 TDD：子代理报告 32 项 RED，后追加缓存 4 项 RED；父代理不将子代理报告替代最终执行证据。
- 父代理首次完整执行复现：46 tests，2 failures / 1 error。
- 修复：关闭 imaplib 的协议内存日志及 stderr debug，避免 LOGIN/正文泄漏；RFC2231 分段文件名解码；multipart attachment 整体列为附件，不自动读取子正文。
- 修复后父代理实际执行：`python -m unittest discover -s tests -q` → 46 tests，OK。
- API TDD：新增 7 tests，最初 7 failures（API 文件缺失）；实现后 7 tests，OK。
- 安装器 TDD：新增 5 tests，最初 5 failures（安装器缺失）；实现后 5 tests，OK。
- 目前父代理完整执行：58 tests，OK，1.315s。具体安全审查与前端联调仍在进行，最终以 verification.md 为准。
- 测试使用合成字符串、临时目录、fake IMAP transport/socketpair，无真实邮箱凭证、无真实邮件操作。
- Windows DPAPI 的当前用户实际加密解密测试通过；163 与 126 真实 TLS/授权/状态/附件验收尚未执行。
