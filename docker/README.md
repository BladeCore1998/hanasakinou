# 容器运行说明

在仓库根目录使用 Docker Compose v2.40.3 或兼容版本。两份文件分别启动，先启动公共服务。前端和 API 只绑定宿主机回环地址，由服务器已有的 Nginx 统一对外提供访问。

| 文件 | 服务 | 网络 |
| --- | --- | --- |
| [docker-compose.common.yml](docker-compose.common.yml) | MySQL、Redis 和 RustFS | 创建 `hanasakinou-common`，默认内部地址为 `mysql:3306`、`redis:6379`、`rustfs:9000`（S3）、`rustfs:9001`（控制台） |
| [docker-compose.yml](docker-compose.yml) | FastAPI 和 Next.js | API 接入应用网络和公共网络，前端只接入应用网络 |

## GitHub Actions 自动打包

向 `main` 推送涉及 `front/`、`backend/` 或[打包工作流](../.github/workflows/docker-publish.yml)的改动，或推送 `v*` 标签时，GitHub Actions 会同时构建并推送两个镜像到 GHCR。

- 前端为 `ghcr.io/bladecore1998/hanasakinou/front`
- 后端为 `ghcr.io/bladecore1998/hanasakinou/backend`

前端和 API 共用一个东八区时间戳版本号（`YYYYMMDDHHMMSS`）。在 [Actions](https://github.com/BladeCore1998/hanasakinou/actions/workflows/docker-publish.yml) 中确认前后端均发布成功后，将运行摘要中的版本配置复制到 `docker/.env` 第一行。例如

```dotenv
IMAGE_TAG=20261218031027
```

Compose 直接从 GHCR 拉取指定版本。版本号必填，镜像标签必须已存在。工作流还保留 `sha-<7 位提交号>` 供追溯。推送 `v1.2.3` 时还会生成 `v1.2.3` 和 `1.2.3`，不生成 `latest`。默认构建 `linux/amd64`，在 **Actions → Build and Publish Images → Run workflow** 中可选择同时构建 `linux/arm64`。

工作流使用内置的 `GITHUB_TOKEN`。如需允许匿名拉取，首次发布后请分别将两个包的[可见性设为 Public](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)。

## 首次启动

没有 `docker/.env` 时，复制[配置样例](.env.example)为 `docker/.env`。已有文件请按[邮件配置](../docs/邮箱注册与找回密码.md#启用真实发信)选择发信方式。分别为 `MYSQL_ROOT_PASSWORD`、`MYSQL_PASSWORD`、`RUSTFS_ACCESS_KEY` 和 `RUSTFS_SECRET_KEY` 设置独立的随机值。`REDIS_PASSWORD` 可选。不要提交该文件。使用旧数据卷前请先看[旧库切换](#旧库切换)。

**启动前检查[外部访问](#外部访问)设置。** 如只需从服务器本机访问，请将相应的 `*_BIND_IP` 设为 `127.0.0.1`。

```powershell
docker compose -f docker/docker-compose.common.yml config --quiet
docker compose -f docker/docker-compose.yml config --quiet
docker compose -f docker/docker-compose.common.yml up -d --wait
docker compose -f docker/docker-compose.yml up -d --pull always --wait
docker compose -f docker/docker-compose.yml ps -a
python deploy/smoke.py --attempts 30
```

- 默认配置下，MySQL 在空卷中创建数据库 `hanasaki` 和业务用户 `hana`。Redis 启用 AOF 持久化。RustFS 通过[镜像内置初始化](https://github.com/rustfs/rustfs/blob/1.0.7/bootstrap/README.md)创建私有桶 `hanasaki`，再次启动会复用该桶并应用默认的公共访问限制。
- 每次启动或重启 `api` 容器时，先执行 `alembic upgrade head`，成功后再启动 Uvicorn。首次连接 MySQL 遇到临时网络错误会重试约 120 秒。迁移失败时容器退出，Docker 会按 `unless-stopped` 策略重启。若持续失败，请停止 `api` 并检查迁移日志。前端可以独立提供检修页。
- 当前编排按单个 API 实例设计。扩展到多副本前，应单独安排迁移，避免多个实例同时修改数据库结构。
- `SKIN` 决定前台的默认外观，留空为新版，填 `classic` 为旧版。修改后重新执行应用启动命令，不需要更换镜像。访客在页脚选过「回到旧版」或「换到新版」的，以自己的选择为准。
- 默认 `MAINTENANCE=true`，切换为 `false` 后重新执行应用启动命令即可开放前台。首次部署不导入示例数据。需要首位管理员时运行 `docker compose -f docker/docker-compose.yml exec api python -m app.cli create-user editor --admin`。

## 测试环境

生产应用和公共服务继续使用 `docker/.env`。测试应用通过 `docker/.env.test` 连接同一组公共容器。**不要用测试配置启动或停止 `docker-compose.common.yml`。**

| 项目 | 生产默认值 | 测试值 |
| --- | --- | --- |
| MySQL 数据库 | `hanasaki` | `hanasaki_test`，专用账号 `hana_test` |
| Redis 逻辑库 | 0 | 1 |
| RustFS 私有桶 | `hanasaki` | `hanasaki-test` |
| Compose 应用项目 | `hanasakinou-app` | `hanasakinou-test`，使用独立的游戏文件卷 |
| 宿主机前端 / API 端口 | 3000 / 8000 | 3001 / 8001 |

仅在还没有测试配置时，从仓库根目录运行 `python docker/test_env.py prepare`。它从 `docker/.env` 复制应用配置，若存在 `backend/.env`，也会生成供本机运行的 `backend/.env.test`。两份文件共用新生成的 MySQL 测试密码。已有文件不会被覆盖。腾讯云 SES 模式会复制地域和模板 ID，需另配测试密钥。旧 SMTP 模式仍复用发信配置。**配置有效凭据后测试会实际发信。** 如需读写 RustFS，请另配仅能访问测试桶的应用密钥。

将生成的 `docker/.env.test` 安全地放到部署机的同一路径。文件含密码，已由 Git 忽略。确认公共容器已启动、测试库名和桶名未被其他业务占用后，在部署机仓库根目录执行以下命令。第一条在现有容器内检查 Redis 1 库、创建 MySQL 测试库和账号、创建私有桶。第二条仅启动测试应用并迁移测试库，不复制生产数据。

```powershell
python docker/test_env.py init
docker compose --env-file docker/.env.test -f docker/docker-compose.yml up -d --wait
```

测试站点使用单独的反向代理域名，将 `/api/v1/` 转发到 `127.0.0.1:8001`，其他页面转发到 `127.0.0.1:3001`。只停止测试应用时执行 `docker compose --env-file docker/.env.test -f docker/docker-compose.yml down`。

直接在本机运行后端时，先完成上述公共容器初始化，再在 `backend` 目录执行以下命令。本机沿用前端开发服务器默认转发的 8000 端口。

```powershell
uv run --env-file .env.test alembic upgrade head
uv run --env-file .env.test uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

## 公共服务配置

两个 Compose 项目共用 `docker/.env`。容器内部端口调整后，服务监听、健康检查和应用连接会同步更新。修改内部端口后按首次启动顺序重新执行两条 `up` 命令。

所有容器默认使用北京时间（`TZ=Asia/Shanghai`，UTC+8）。MySQL 的默认会话时区和日志时间跟随容器系统时区。修改 `TZ` 后重新执行两组 `up` 命令使配置生效。

| 服务 | 配置说明 |
| --- | --- |
| MySQL | API 和 Alembic 共用 `MYSQL_HOST`、`MYSQL_PORT`、`MYSQL_DATABASE`、`MYSQL_USER`、`MYSQL_PASSWORD` 和 `MYSQL_CHARSET`。排序规则使用该字符集的默认值。只有 MySQL 容器接收 root 密码。 |
| Redis | 使用默认用户和 `REDIS_HOST`、`REDIS_PORT` 连接。`REDIS_DB` 可选 0 至 15。`REDIS_PASSWORD` 留空或省略时关闭认证，设置后 Redis 和健康检查使用同一密码。 |
| RustFS | `RUSTFS_ENDPOINT` 留空时 API 使用容器内 S3 地址，也可填写完整的 HTTP 或 HTTPS 地址。`RUSTFS_REGION` 和 `RUSTFS_BUCKET` 设置区域和桶名。`RUSTFS_CONSOLE_ENABLE=true` 默认启用管理控制台。 |

在服务器本机打开 [RustFS 管理控制台](http://127.0.0.1:9001)，选择 [Key Login](https://docs.rustfs.com/en/administration/console)，使用 `docker/.env` 的 `RUSTFS_ACCESS_KEY` 作为管理员账号、`RUSTFS_SECRET_KEY` 作为密码。新部署需自行设置这两个值。

API 使用独立的 `RUSTFS_APP_ACCESS_KEY` 和 `RUSTFS_APP_SECRET_KEY`。测试与正式环境各自配置。已部署小游戏的站点也需要扩展应用密钥的权限，并[迁移旧封面和头像](../docs/歌单与管理后台.md#迁移已有封面和头像)。桶保持私有，缺少凭据时需要读写 RustFS 的接口返回 503。

| 对象前缀 | 用途 | 应用权限 |
| --- | --- | --- |
| `games/*` | 小游戏文件及封面 | GetObject、PutObject、DeleteObject |
| `songs/covers/*` | 自定义歌曲封面 | GetObject、PutObject、DeleteObject |
| `users/avatars/*` | 用户头像 | GetObject、PutObject、DeleteObject |
| `songs/imports/*` | 确认导入的歌单 CSV | PutObject |

Compose 按项目名 `hanasakinou` 管理三个命名卷，沿用原有卷名。更换桶名会初始化新桶，已有对象需单独迁移。

直接运行后端时按 [backend/.env.example](../backend/.env.example) 配置 `backend/.env`，使用从本机可达的 MySQL 8。API 和 Alembic 共用 `MYSQL_*` 连接参数，`MYSQL_PASSWORD` 必填。

## 小游戏资源

发布前在 `.env` 设置与主站分开的固定游戏主机名 `GAME_DOMAIN`（不带协议或路径），为该主机配置 DNS、HTTPS 和 [Nginx 游戏虚拟主机](../deploy/nginx.conf.example)。API 使用 RustFS 私有桶保存投稿文件与封面，命名卷 `game-files` 保留断点续传分块和历史文件。备份 MySQL 时同时保存桶和卷。升级时按[迁移已有投稿](../docs/小游戏接入与部署.md#迁移已有投稿)操作。

上传参数可在测试站 `docker/.env.test` 和正式站 `docker/.env` 分开设置。已有配置不填这两项也会采用下面的默认值。

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `GAME_UPLOAD_CONCURRENCY` | 8 | 每个 API 进程同时接收的文件分块数，范围 1 至 16。另有相同数量的等待名额。 |
| `GAME_UPLOAD_WAIT_SECONDS` | 10 | 等待空位的最长秒数，范围 0 至 30。设为 0 即关闭排队。 |

更新服务器上的 Compose 文件，将对应环境的 `IMAGE_TAG` 改为包含本次前后端改动的已发布版本。先在测试站验证，再按需更新正式站。仅调整上述两个变量时沿用当前镜像版本，重新执行对应的 `up` 命令即可。

```sh
# 测试站
docker compose --env-file docker/.env.test -f docker/docker-compose.yml up -d --pull always --wait
# 正式站
docker compose --env-file docker/.env -f docker/docker-compose.yml up -d --pull always --wait
```

## 外部访问

`docker-compose.common.yml` 直接读取 `docker/.env` 中的绑定地址和宿主机端口。应用容器仍通过内部网络连接，无需改动 `MYSQL_HOST`、`REDIS_HOST` 和 `RUSTFS_ENDPOINT`。

| 服务 | 宿主机绑定地址 | 宿主机端口 | 容器端口 |
| --- | --- | --- | --- |
| MySQL | `MYSQL_BIND_IP=0.0.0.0` | `MYSQL_HOST_PORT=3306` | `MYSQL_PORT` |
| Redis | `REDIS_BIND_IP=0.0.0.0` | `REDIS_HOST_PORT=6379` | `REDIS_PORT` |
| RustFS S3 | `RUSTFS_BIND_IP=0.0.0.0` | `RUSTFS_HOST_PORT=9000` | `RUSTFS_PORT` |
| RustFS 管理控制台 | `RUSTFS_CONSOLE_BIND_IP=0.0.0.0` | `RUSTFS_CONSOLE_HOST_PORT=9001` | `RUSTFS_CONSOLE_PORT` |

上表为 `.env.example` 的默认值。启用前请在安全组中限制客户端来源，管理控制台只允许受信任的管理地址。远程登录请使用 HTTPS 或 SSH 隧道，避免通过公网明文传输管理员密钥。

`REDIS_BIND_IP` 和 `REDIS_PASSWORD` 独立生效。即使密码为空，Redis 也默认绑定所有 IPv4 网卡。免密时请将访问限制在[受信任的网络](https://redis.io/docs/latest/operate/oss_and_stack/management/security/)内，避免公网直连。更改密码后重新执行两组启动命令。

例如将 `RUSTFS_HOST_PORT` 和 `RUSTFS_CONSOLE_HOST_PORT` 分别改为 `19000` 和 `19001` 后，执行 `docker compose -f docker/docker-compose.common.yml up -d --wait rustfs`。容器内仍使用 9000 和 9001，后端的 S3 地址无需修改。

仅供本机或 SSH 隧道使用时，将相应的 `*_BIND_IP` 设为 `127.0.0.1`。仅供内网访问时可指定宿主机的内网 IP。配置访问限制时参阅 [Docker 端口发布说明](https://docs.docker.com/engine/network/port-publishing/)和 [Docker 防火墙说明](https://docs.docker.com/engine/network/packet-filtering-firewalls/)。

```powershell
docker compose -f docker/docker-compose.common.yml up -d --wait
docker compose -f docker/docker-compose.common.yml ps
```

只调整某个服务的宿主机映射时，可在第一条命令末尾加服务名，例如 `mysql`。受影响的容器会重建，连接会短暂中断，命名卷保留。

## 服务器反向代理

Compose 不运行 Nginx。将[代理示例](../deploy/nginx.conf.example)合并到服务器已有的站点配置中，沿用实际域名和证书。将 `limit_req_zone` 和 `limit_conn_zone` 放在 `http` 中，代理规则放在对应的 `server` 中。`/api/v1/` 原样转发到 `127.0.0.1:8000`，其余请求转发到 `127.0.0.1:3000`。

小游戏投稿出现 HTTP 413 时，先在浏览器网络面板查看失败请求的响应正文。

- 如果 `PUT /api/v1/games/versions/<版本>/files/<序号>` 返回 HTML 或空响应，检查主站 HTTPS 入口和每层代理的请求体限制及错误日志。网页默认按 4 MiB 分块上传。为支持单次上传完整的 100 MB 文件，请将该路径的 `client_max_body_size` 设为 `100000000`。后端按文件清单校验每版 500 MB 的总上限。仅套用通用代理规则可能继承站点的 `32k` 限制。保留其他路径的限制。
- 如果响应包含「文件大小与清单不符」或「文件超限」，检查后端收到的 `Content-Length`、实际分块长度及 `offset` 与文件清单是否一致。
- 如果失败的是创建版本或更新资料，检查含封面和清单的独立规则（`8m`）。文件分块只适用于上述 PUT 请求。

小游戏上传出现 HTTP 429 时，按以下两处分别检查。

- **Nginx**　检查错误日志是否出现 `limiting connections` 和 `game_uploads`。示例对每个 IP 限制 4 路，投稿资料和文件上传共享。将 `limit_conn_status 429;` 放在这两条规则内，确保连接超限返回 429。测试站的 API 上游默认是 `127.0.0.1:8001`，正式站是 `127.0.0.1:8000`，合并规则时保留本站实际端口。
- **后端**　响应含「当前上传较多，请稍后重试」表示队列已满或等待超时。浏览器对文件分块自动重试最多 3 次，默认等待 1、2、4 秒，其他写请求不会自动重放。若反复出现，先检查磁盘写入、带宽和 API 响应时间，再调整上传参数。需要恢复原先的即时拒绝行为时，设并发为 4、等待秒数为 0。

使用 `sudo nginx -t` 检查配置，通过后执行 `sudo systemctl reload nginx`。上面的冒烟检查会分别访问两个回环端口。代理配置完成后，再用实际域名执行 `python deploy/smoke.py https://example.com` 验证同源访问。

如果曾部署含 `gateway` 的应用项目，请在切换后确认并移除遗留的网关容器。常规应用更新无需重载服务器 Nginx。

## 更新与停止

从独立 `migrate` 服务切换到新版编排时，确认旧迁移已结束，并用 `docker compose -f docker/docker-compose.yml ps -a` 核对应用项目中的容器。若只有旧迁移容器需要清理，首次更新在下面的 `up` 命令末尾加 `--remove-orphans`。该选项会移除同一项目中所有已从编排删除的服务容器。

更新前备份数据库，记下当前版本号。仅更新应用时，修改 `docker/.env` 第一行的 `IMAGE_TAG`，在仓库根目录执行以下命令。公共服务版本保持不变。

```powershell
docker compose -f docker/docker-compose.yml up -d --pull always --wait
```

部署到公网前在入口配置 HTTPS，并将 `SECURE_COOKIE` 设为 `true`。若接入上游代理，按实际受信任代理配置来源 IP。

故障时分组查看日志。修复后重新执行对应的启动命令。

```powershell
docker compose -f docker/docker-compose.common.yml logs --tail 100 mysql redis rustfs
docker compose -f docker/docker-compose.yml logs --tail 100 api front
```

只停止应用时执行第一条。全部停止时依次执行两条，保留数据卷。

```powershell
docker compose -f docker/docker-compose.yml down
docker compose -f docker/docker-compose.common.yml down
```

## 旧库切换

公共服务沿用旧 Compose 项目名 `hanasakinou` 和原有卷名。切换前先备份并用旧配置停止旧容器，保留数据卷和原凭据。已初始化的 MySQL 卷不会根据 `MYSQL_DATABASE` 自动改名、迁移数据或重设密码。

若原库为 `hana`，先单独启动 MySQL，使用管理员账号创建 `hanasaki` 并授权给已有的 `hana` 用户。将旧库备份恢复到新库，保留 `alembic_version`，核对表和数据后再按首次启动顺序启动两组服务。Alembic 只升级目标库的表结构。回滚时使用匹配版本的备份，避免直接降级删除业务表。
