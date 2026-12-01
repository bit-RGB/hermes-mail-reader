# 前端验证记录

- 实现文件：`plugin/desktop/plugin.js`，无构建 ESM，仅 SDK / React / jsx-runtime。
- 真实执行：`node --test tests/frontend.test.mjs` → 20 tests、20 pass、0 fail。该入口会导入 races 测试，不要再把 frontend-races.test.mjs 同时作为额外入口，否则会重复计数。
- 语法检查：`node --check plugin/desktop/plugin.js` → exit 0。
- 父代理独立浏览器执行：在 `frontend-browser.html` 中使用真实 React 19.2.0 + Chromium DOM 执行 `frontend-browser-smoke.mjs`，12 项交互检查全部 true：缓存初始化、五列50行、星标勾选不打开、HTML sandbox/CSP、渲染后已读、人工未读保持、无自动附件下载、精确下载参数、按需翻页、离线保缓存、服务器搜索、切scope清理。
- 浏览器中 SDK、REST 和原生下载器均为显式 fixtures，未连接任何真实邮箱。此结果不能替代实际 Hermes SDK 挂载与系统另存窗口验收。
- 截图 API 返回黑帧，未将黑帧作为交付截图。界面 DOM 检查通过不代表视觉验收通过。
- 父代理补充回归：实际 recipient、account-bound opaque id、主题与缓存说明；先 19 pass/1 fail，再修复为20 pass。
- 独立集成审查已完成（见 integration-review.md），无阻塞问题。父代理补充2项RED→GREEN回归，修复epoch-only失活及外部浏览器能力缺失无提示；最终 `node --test tests/frontend.test.mjs`：22 tests，22 pass，0 fail。正式安装尚未执行。
