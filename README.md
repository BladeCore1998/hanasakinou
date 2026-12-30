# 花咲浓Official · Hanasaki Nou

花咲浓Official 的虚拟主播网站。Next.js 负责官网和管理页面，FastAPI 负责歌单管理、身份验证和游戏服务。两端独立构建，浏览器统一访问同源的 `/api/v1`。本地由 Next.js 转发，部署时由服务器已有的 Nginx 分流。

[项目美术参考](art/README.md) 收录了[花咲浓的低跟花扣鞋版设定图](art/hanasaki-nou/花咲浓-角色设定图-低跟花扣鞋版.png)和[观众小花浓的签名版设定图](art/hanasaki-nou/xiaohuanong/小花浓-直播间观众设定图.png)。

[花咲浓角色档案](docs/花咲浓-角色档案.md) 整理了太行山紫藤树的身世、直播与三期造型。另见[作品考据](docs/花咲浓-作品考据.md)、[美术来源](art/hanasaki-nou/bilibili/README.md)和[离线图册与投稿索引](art/hanasaki-nou/bilibili/index.html)。

## Docker 部署

按[容器运行说明](docker/README.md)在 `docker/.env` 中统一配置 MySQL、Redis 和 RustFS，参见[配置样例](docker/.env.example)。MySQL 数据库与 RustFS 私有桶默认都叫 `hanasaki`。已有旧库 `hana` 时，请先阅读[旧库切换说明](docker/README.md#旧库切换)。在仓库根目录依次启动公共服务和应用。

在 `docker/.env` 第一行填写[构建记录](https://github.com/BladeCore1998/hanasakinou/actions/workflows/docker-publish.yml)中前后端均发布成功的版本，例如 `IMAGE_TAG=20261218031027`。前端和 API 共用该版本。

```powershell
docker compose -f docker/docker-compose.common.yml up -d --wait
docker compose -f docker/docker-compose.yml up -d --pull always --wait
```

每次启动 `api` 容器时都会先执行 Alembic 迁移，迁移成功后才启动 API。单独更新应用只需执行第二条命令。旧版部署首次切换时请[清理旧迁移容器](docker/README.md#更新与停止)。按[宿主机代理示例](deploy/nginx.conf.example)将 `/api/v1/` 转发至 `127.0.0.1:8000`，其余页面转发至 `127.0.0.1:3000`，通过服务器域名访问。

公共服务启动时映射 MySQL、Redis、RustFS S3 接口和管理控制台端口。Redis 默认绑定所有 IPv4 网卡，留空密码也不会改变绑定地址。请在启动前检查[公共服务外部访问](docker/README.md#外部访问)设置。

## 本地运行

使用 MySQL 8、Node.js 24、pnpm 11、Python 3.11 至 3.13 和 uv。先在 MySQL 8 上创建 `hanasaki` 数据库并授权业务用户，按[后端配置样例](backend/.env.example)填写 `backend/.env` 中的 `MYSQL_*` 连接参数。以下命令在两个终端分别从仓库根目录执行。

**终端一，启动 API**

```powershell
cd backend
uv sync --frozen
uv run alembic upgrade head
uv run python -m app.cli seed-demo
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

API 和 Alembic 只使用 MySQL 8，缺少 `MYSQL_PASSWORD` 时会报错。示例导入可选，只在歌单为空时写入，正式库跳过此步。[存活检查](http://127.0.0.1:8000/api/v1/health) 不访问数据库，[就绪检查](http://127.0.0.1:8000/api/v1/ready) 检查迁移版本和业务表。开发环境可访问 [OpenAPI 文档](http://127.0.0.1:8000/docs)。

**终端二，启动网站**

```powershell
cd front
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1
```

打开 [首页](http://127.0.0.1:3000)。页面包括[哔哩哔哩直播间入口](https://live.bilibili.com/21345204)、[歌单](http://127.0.0.1:3000/songs)、[关于我](http://127.0.0.1:3000/about)、[小游戏](http://127.0.0.1:3000/games)、[登录与注册](http://127.0.0.1:3000/account)和[管理后台](http://127.0.0.1:3000/admin)。请使用同一主机名和端口访问。

### 上传文件

歌曲封面、用户头像、确认导入的歌单 CSV、小游戏文件和封面统一保存在 RustFS 私有桶。按[应用权限说明](docker/README.md#公共服务配置)配置密钥，裸机运行时填写 `backend/.env` 中的 `RUSTFS_*`。升级已有站点时请同时备份 MySQL 和私有桶，并按[图片迁移步骤](docs/歌单与管理后台.md#迁移已有封面和头像)转存历史图片。未迁移的旧图片仍可读取。

### 小游戏投稿

首次开发请阅读[小游戏开发指南](front/public/guides/game-development.md)。[网页指南](http://127.0.0.1:3000/games/guide)使用同一份 Markdown，可以下载《等花开》示例、复制 SDK 代码和查阅打包要求。

在 [小游戏大厅](http://127.0.0.1:3000/games) 选择游戏。登录投稿时可选择单 HTML、ZIP 或导出目录，先点「本地试玩」检查作品，再上传草稿、预览和送审。单文件最多 100 MB，每个版本展开后最多 500 MB。本地自定义小游戏放在项目根目录的 `custom-games/`，该目录由 Git 忽略。独立构建后只上传包含 `index.html` 的成品目录。

投稿可附封面，大厅展示投稿人的当前昵称，各列表每页显示 9 项。在「我的投稿」点「编辑资料」可以修改名称、简介和封面，无需重传游戏文件。「投稿审核」只显示待审核的版本，管理员可在「上架管理」处理下架和切换版本。新版通过审核前，玩家仍可游玩原上架版本。每款游戏除上架版外保留最近创建的 3 个历史版本，已通过和已退回合计，详见[历史版本保留规则](docs/小游戏接入与部署.md#历史版本保留规则)。

「上架管理」按作品分页，每款游戏显示一张卡片，展开「历史版本」可预览或切换已通过的版本。每款游戏独立从 V1 开始编号，新建版本依次递增。升级到数据库版本 `0010` 后，已有版本按创建顺序补号。

大厅默认按「最新」展示当前上线版本。「最热门」按累计游玩次数排序，次数相同时优先展示点赞更多的作品。登录后可在游戏卡片和播放器中点赞或取消点赞。游客也计入游玩次数。详见[统计规则](docs/小游戏接入与部署.md#点赞游玩和访问统计)。

接入 [HanaGame SDK](docs/小游戏接入与部署.md#云存档与个人统计) 后，游戏可以为登录账号保存云存档、统计和[成就进度](docs/小游戏接入与部署.md#接入账号成就)。同一作品跨设备、跨版本共享记录。本机存档保持独立。播放器自动统计游玩时长，点击「我的成就」可查看数据。玩家允许后，游戏可以读取本次游玩的昵称和头像。玩家可在「社区排行榜」选择在这款游戏的榜单公开当前头像。部署前需将数据库升级至 `0015`。

投稿次数不限。上传时可暂停或取消，24 小时内可在「我的投稿」选择原文件续传。作者可以撤回审核或删除自己的未上线版本，在线版本需先申请下架。删除最后一个版本会一并删除作品、排行榜及本作所有玩家的云存档、统计、游玩时长和成就。审核结果仅发送至作者绑定的邮箱。腾讯云 SES 使用独立的审核通知模板。

在已上架游戏的卡片或播放器点「分享」，可以复制固定链接、保存带二维码的海报，或通过微信、QQ 等转发。作品更新后原链接和二维码仍指向当前上架版本。详见[分享游戏](docs/小游戏接入与部署.md#分享游戏)。

投稿文件与封面保存在 RustFS 私有桶。正式部署需要配置应用密钥、固定游戏域名 `GAME_DOMAIN`、对应的 DNS 记录、HTTPS 和 [Nginx](deploy/nginx.conf.example)。同时备份数据库、私有桶和未完成上传的文件卷。已有投稿见[小游戏迁移步骤](docs/小游戏接入与部署.md#迁移已有投稿)。

业务接口和上传分块单次等待 60 秒。部署时同步更新 Nginx 代理超时，文件上传路径保留 120 秒代理超时。写请求超时后请先刷新查看保存结果，避免重复提交。

### 检修页和 404

`pnpm dev` 默认展示正常网站。`pnpm build` 后运行 `pnpm start` 或使用 Docker 部署时，前台默认展示检修插画，保留直播间入口。管理页和 API 照常使用。两种模式都能直接预览 [检修页](http://127.0.0.1:3000/maintenance)，[不存在的地址](http://127.0.0.1:3000/404) 返回 HTTP 404 和独立插画。

网站完工后，在前端启动环境或 `front/.env.local` 中设置 `MAINTENANCE=false`，重启前端即可开放。设为 `true` 可强制开启检修。Docker 部署在 `docker/.env` 中设置，从 `docker` 目录执行 `docker compose up -d front`。新增前台路由时同步更新 [检修路径列表](front/proxy.ts)。

### 新版与旧版

前台默认显示新版「紫藤花庭」。访客点页脚的「回到旧版」会换成原来的样子，选择保存在 `skin` Cookie 中，一年内有效，旧版页脚有「换到新版」。需要全站默认旧版时，在前端启动环境、`front/.env.local` 或 `docker/.env` 中设置 `SKIN=classic` 并重启前端，已经自己选过的访客不受影响。

旧版的首页和「关于我」在 [front/app/classic](front/app/classic)，其余页面与新版共用同一份代码，由 [proxy.ts](front/proxy.ts) 改写地址，地址栏不变。检修页、404 和管理后台不分版本。

### 账号与内容

访客可在 `/account` 用邮箱验证码注册，忘记密码时通过邮箱验证重设。本地试玩可以在 `backend` 执行 `uv run --frozen python -m dev.preview` 替代上面的 API 启动命令。预览使用独立数据库，验证码写入 `.local-preview/latest.txt`。真实投递请参见[腾讯云 SES API 发信配置](docs/邮箱注册与找回密码.md#启用真实发信)。

直接运行后端时，在 `backend` 下执行 `uv run --frozen alembic upgrade head` 并按需创建首位管理员，密码通过终端交互输入。普通账号省略 `--admin`。正式环境没有固定的管理员密码。

```powershell
uv run python -m app.cli create-user editor --admin
```

管理员从「我的账号」进入 `/admin`，可编辑歌曲、上传或查询封面、批量导入导出 CSV、调整排序和置顶、保存草稿、发布和撤回歌曲及管理用户角色。普通用户可以浏览已发布歌曲、随机点歌和试玩游戏。歌单每页 8 首，可按歌名或歌手排序，随机点歌覆盖当前筛选结果。详见[歌单与管理后台](docs/歌单与管理后台.md)。登录会话默认有效期为 7 天。页面中只要存在示例数据，相应栏目就会标记「示例」。

首页花架在电脑上每次挂出五到九首，手机上三到七首，用左右按钮、方向键或手指滑动翻到后面的歌。点歌名或「浇水点歌」会给出可复制的点歌文字，不会自动发送。

仅管理员可在[数据分析](http://127.0.0.1:3000/admin?tab=analytics)查看全站累计、今日和昨日访问次数。访问趋势可切换「近 7 天」「近 30 天」和「全部」，可按月查看历史每日明细。

[品牌文案、首页和「关于我」的内容](front/lib/content.ts) 随前端构建，翻唱列表、开门时段、四身衣服、古树名牌和年轮都在这一个文件里改。首页的歌名直接来自已发布的歌单。前台插画、配色和排版约定见[紫藤花庭](art/hanasaki-nou/nou/README.md)，排版在 [nou.css](front/app/nou.css)，场景、金线和圆角在 [nou-garden.css](front/app/nou-garden.css)。旧版和管理后台沿用[紫藤花素材](art/hanasaki-nou/wisteria/README.md)。正式内容请在无演示数据的库中发布。

## 工程与验证

| 路径 | 职责 |
| --- | --- |
| [front/app](front/app) | 用户页面与管理页面，管理表单按需加载 |
| [front/services](front/services) | API 请求、响应校验、超时、读取重试和缓存 |
| [backend/app](backend/app) | FastAPI 路由、账户、业务查询和 SQLAlchemy 模型 |
| [backend/migrations](backend/migrations) | Alembic 迁移，由 `api` 容器启动时自动执行 |
| [docker](docker/README.md) | 公共服务包含 MySQL、Redis 和 RustFS，应用包含前端和 API |
| [游戏接入约定](front/games/README.md) | 引擎隔离与[选型评估](docs/小游戏引擎评估.md) |

本机预览和自动化测试需要 MySQL 8 的 `mysqld` 可执行文件。将其加入 PATH，或在 `backend/.env` 中把 `MYSQL_BIN` 设为 MySQL 8 的 bin 目录。预览使用 `backend/.local-preview/mysql/` 保存独立实例数据。测试使用临时目录和随机回环端口，每个测试有独立数据库，进程正常退出后清理。

后端在 `backend` 内运行 `uv run --frozen python -m pytest -q`。迁移完成后可用 `uv run alembic check` 对照模型。

前端在 `front` 内执行以下命令。浏览器测试会启动临时 MySQL 8 实例、API 及生产预览，默认使用 3000、8000 端口。已有本机预览时，在构建和测试前设置 `$env:E2E = "1"`，改用独立的 `.next-e2e` 构建和 13001、18001 端口。已安装 Chrome 时可用 `$env:BROWSER_CHANNEL = "chrome"` 替代安装 Chromium。

```powershell
pnpm check
pnpm build
pnpm exec playwright install chromium
pnpm exec playwright test --workers=1
```

对运行中的本地网站，可在仓库根目录使用 `python deploy/smoke.py http://127.0.0.1:3000` 只读检查页面与 API。

[查看改动记录](docs/改动记录/README.md)
