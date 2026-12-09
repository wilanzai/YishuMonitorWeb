亿数通卷市场监控网页版恢复包
================================

文件：
- index.html：页面结构、登录表单
- style.css：网页样式
- app.js：登录、Worker 请求、60 秒刷新
- worker.js：Cloudflare Worker 后端源码

部署：
1. Cloudflare Pages 只上传 index.html、style.css、app.js，放在同一目录。
2. worker.js 是后端代码，需要部署到 Cloudflare Worker，Worker 名称保持 yishu-tongjuan-api。
3. Worker 绑定 KV：YISHU_AUTH_KV。
4. Worker Secrets：YISHU_APP_PASSWORD（网页访问密码）、YISHU_SESSION_SECRET（随机长密钥）。
5. 前端默认请求 https://yishu-tongjuan-api.shengjiaxedo.workers.dev。如 Worker URL 变了，修改 app.js 的 WORKER_BASE_URL。
6. 访问 /diag 可查看 KV/Secret 是否配置（只返回布尔值）。

注意：
此恢复包的 Worker 每轮扫描前 3 页、每页 10 条（最多 30 条），最低价数量仅按已扫描数据统计。它不是全市场全量统计；若要精确统计 100 条或显示 >=100，需要继续修改并验证上游分页规则。
账号密码只在登录时提交给自己的 Worker，不要分享账号密码、Token 或 Secret。
