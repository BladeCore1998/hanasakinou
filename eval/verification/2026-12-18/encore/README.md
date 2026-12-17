# 圣诞返场验证记录

2026 年 12 月 18 日，Windows 本地环境，Node.js 24.18、pnpm 11.12、Chrome、SQLite。操作使用临时账号、临时数据库和本地收件箱。

- [后端测试日志](backend.log) 共 20 项通过，包含首次九阶后继续结算、同一局两个并发请求、过期局清理、前 50 名之外的个人排名、登录与重置密码。在独立 SQLite 文件执行 Alembic 升级和模型对照，无遗漏迁移。
- 前端 lint、类型检查和生产构建通过。[Playwright 结果](browser/.last-run.json) 共 18 项通过，包含 4 项物理规则测试。首次运行 15 项通过，补充长局重放、冷却与账号隔离后在独立端口复测。手势、键盘、失焦暂停、摇铃、报名、接口响应丢失后重试和贺卡导出均覆盖。
- 在 320×568、375×667、390×844、768×1024、1440×900 视口检查横向溢出以及舞台和工具栏可见范围。均为 Chrome 模拟视口，未覆盖真机、Safari、Docker 或 MySQL。
- 本机现有预览的 /games、就绪接口、积分榜和竞速榜接口及三份游戏 WebP 素材均返回 HTTP 200。

[大厅](browser/member-邮箱注册、开局合成、暂停、改密、重新登录/games.png) · [练习](browser/encore-练习支持拖动、触屏、遮罩暂停、图鉴、摇铃与重新开局/practice.png) · [挑战](browser/encore-登录投放，网络失败重试，双榜切换且游客可查榜/challenge.png) · [积分榜](browser/encore-登录投放，网络失败重试，双榜切换且游客可查榜/ranking.png) · [贺卡](browser/encore-登录投放，网络失败重试，双榜切换且游客可查榜/card.png)

## 复测

在 backend 目录执行 `uv run --frozen python -m pytest -q`。在 front 目录执行以下命令，结果写入默认测试目录，不覆盖本次留档。

```powershell
$env:E2E = "1"
$env:BROWSER_CHANNEL = "chrome"
pnpm check
pnpm build
pnpm exec playwright test --workers=1
```
