# 多账号后端交付

- CredentialStore新增DPAPI v2集合、active_id及稳定公开id。兼容旧单账号读取，读时不迁移；成功变更原子写入，其他账号保留，重复添加明确拒绝，不返回授权码。
- MailService新增公开账号列表、添加和选择；邮件操作在同一profile进程内锁内验证作用域。两个及以上账号省略scope拒绝，显式过期scope拒绝，拒绝发生在缓存/网络动作之前。缓存仍按账号隔离。
- REST新增GET/POST accounts、POST accounts/select；保留旧PUT account兼容语义，账号选择由前端再GET读回。
- tests/test_multi_accounts.py先RED再实现；多账号省略scope漏洞另以service/REST各六类请求复现后修复，证据multi-account-backend-red.txt、multi-account-scope-red.txt。
- 最终全量Python95项通过；独立复检实际执行多账号18项通过，具体回读见multi-account-independent-recheck.md。未以子代理失败当作实现成功。
- 已安装核心/API哈希回读及隔离临时home的合成API运行通过，见install-checks-0.1.4.json。未读取真实credentials.bin或执行真实邮箱登录，未修改其他profile或重启进程。
- 实施与验证全貌、前端62项浏览器fixture及需用户重启的边界见multi-account-report.md。跨进程同时修改同一profile不在进程内RLock保证之内。
