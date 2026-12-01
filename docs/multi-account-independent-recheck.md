# 多账号独立复核（定向复检）

## 结论

I-1：关闭。多账号缺失 account_id 的请求在邮件操作持有同一 profile 锁期间被拒绝，REST 返回 409 / ACCOUNT_SCOPE_REQUIRED。

M-1：关闭。账号菜单内部滚动不再关闭菜单，外部滚动仍关闭菜单。

本次定向阅读与实际执行范围内，未发现新增 Critical / Important。此结论不是全项目审计或真实邮箱集成认证。

## 代码与回归证据

### I-1

- mail_reader/service.py:24–32、35–45：所有服务实例按规范化 profile 根路径共享进程内 RLock；装饰器在执行邮件操作期间持锁。
- service.py:48–63：_record 读取 registry 后，当 account_id 为 None 且账号数大于 1 时，先抛出 ACCOUNT_SCOPE_REQUIRED，再选择活动账号。显式 scope 仍进行格式校验和 STALE_ACCOUNT 检查。
- service.py:123–186、226–233：messages、refresh、search、body、flags、attachment 均通过持锁入口调用 _record；拒绝发生在连接邮箱之前，正文缓存命中也不能绕过。messages 的未配置空列表兼容分支只在 credentials.load() 无记录时成立；合法多账号 registry 必须有活动账号，不能由该分支绕过。
- mail_reader/credentials.py:64–94、152–154：registry 验证活动账号存在，load 仅返回该活动记录；未配置/唯一账号不会被新增多账号条件误拒绝。
- plugin/dashboard/plugin_api.py:40–47、111–144：ACCOUNT_SCOPE_REQUIRED 映射 HTTP 409，六类邮件路由均将 scope 传给服务层。
- tests/test_multi_accounts.py:117–126：六类缺失 scope 操作均断言 ACCOUNT_SCOPE_REQUIRED，client_factory 设置为遇调用即失败，验证服务层拒绝不触发网络客户端。
- tests/test_multi_accounts.py:207–215：同六类操作经 REST 逐一断言 409 和准确错误码。
- 同文件既有用例同时覆盖显式过期/畸形 scope、缓存隔离、账号持久化、失败保留原凭证及唯一账号兼容路径。

### M-1 与相邻异步回归

- plugin/desktop/plugin.js:420–434：dismiss 仅对菜单不包含的事件目标关闭菜单；捕获阶段 scroll 监听及清理保持配对，resize、外部点击和 Escape 关闭路径仍保留。
- tests/frontend-accounts.test.mjs:104–113：直接调用已注册 scroll 回调，菜单目标滚动后仍有菜单，外部目标滚动后菜单消失。
- plugin.js:301–347、436–460：切换账号推进 revision，重置旧操作锁和 UI；flags 回包、异常及 finally 均受 live(rev) 保护。
- tests/frontend-accounts.test.mjs:126–130：旧账号 flags 延迟回包不能修改新账号星标，不能使其控件锁定，也不能残留旧结果。

## 实际执行

工作目录：C:/Users/dell/Desktop/邮件读取插件

命令：python -B -m unittest discover -s tests -p test_multi_accounts.py -q

实际返回：

    Ran 18 tests in 1.255s
    OK
    exit_code: 0

命令：node --test tests/frontend-accounts.test.mjs

实际返回：

    tests 18
    pass 18
    fail 0
    cancelled 0
    skipped 0
    todo 0
    exit_code: 0

两项缺失 scope 回归、内部/外部滚动回归和旧 flags 回包回归均包含在以上通过结果内。

## 剩余风险与边界

- 前端使用确定性模拟 React host，不是浏览器：真实桌面中的 DOM 事件传播、长账号列表滚动、焦点与布局仍需人工验收。当前滚动用例直接覆盖菜单自身及外部目标；菜单后代由 contains 语义覆盖，未单独执行真实 DOM 用例。
- 锁原子性通过代码确认；本次指定测试未执行并发时序压力测试。RLock 是进程内保护，不据此承诺多个独立服务进程同时写同一 profile 的跨进程互斥。
- 无真实邮箱连接、真实凭证或真实 mail-reader 数据验证；测试仅使用合成账号、FakeClient、临时 profile 和内存 REST 客户端。DPAPI 仅处理测试生成的合成凭证。
- 未扩大到全量测试、发布包或其他项目；不对这些范围作无缺陷保证。

## 操作约束

未修改源码、测试或配置；未调用其他模型或子代理；未读取真实 mail-reader 数据/凭证，未连接真实邮箱；未使用 Git，未安装依赖，未重读历史报告全文。Python 使用 -B 禁止写入字节码；测试自身仅在 Hermes scratch 下创建并清理合成数据临时目录。唯一持久交付写入为本报告。
