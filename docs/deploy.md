# Linux 部署、备份与回滚

## 首次导入的图片来源

图鉴原图和上传内容都存在 SQLite 的图片表，不随前端发布，也不存入生产媒体目录。使用完整 Git 工作树时，首次导入或从路径版升级会从固定提交 `0a4e3bc` 读取 12 张原图；当前工作树没有图片副本。浅克隆先取得该提交（如 `git fetch --unshallow`）。无 Git 的发布环境可在有完整历史的构建机准备一次性种子包：

```sh
git archive --format=tar.gz -o dolldocument-seed-images.tar.gz 0a4e3bc frontend/public/catalog
# 在发布环境解压到受控临时目录，运行首次导入或升级时指向下列路径：
export DOLL_SEED_IMAGES_DIR=/path/to/unpacked/frontend/public/catalog
```

种子包只供初始化，不放 Web 根目录；服务启动后不需要种子包、Git 或图片目录。现有数据库不必重新播种。

## 发布到自己的反代

1. 在 CI 或开发机执行 `cd frontend && npm ci && npm run build`。将构建的 `frontend/dist/` 随同版本后端放入 `/srv/dolldocument/releases/<release>/`，生产不传 `node_modules/`，也不运行 Node/Vite。
2. 为本服务创建专用用户 `dolldocument`，在 release 目录创建 Python venv、安装 `backend/requirements.txt`，并将 `/srv/dolldocument/current` 指向该 release。服务账号不能修改发布树，反代必须能读取前端产物及访问父目录。
3. 安装 [环境变量示例](../deploy/dolldocument.env.example) 到 `/etc/dolldocument.env`（root、0600），填写正式主机名、HTTPS 域名和随机密钥（例如 `python3 -c 'import secrets; print(secrets.token_urlsafe(64))'`），后续升级保留密钥。以下示例以 root 执行，按实际代理账号替换 `www-data`：

```sh
install -d -m 0755 /var/lib/dolldocument
install -d -m 0700 -o dolldocument -g dolldocument /var/lib/dolldocument/db
install -d -m 0750 -o dolldocument -g dolldocument /var/lib/dolldocument/static
cd /srv/dolldocument/current
set -a
. /etc/dolldocument.env
set +a
doll_manage() { sudo -u dolldocument --preserve-env=DOLL_DEBUG,DOLL_SECRET_KEY,DOLL_ALLOWED_HOSTS,DOLL_CSRF_TRUSTED_ORIGINS,DOLL_DB_PATH,DOLL_STATIC_ROOT,DOLL_MEDIA_ROOT,DOLL_SEED_IMAGES_DIR "$PWD/.venv/bin/python" "$PWD/backend/manage.py" "$@"; }
doll_manage check --deploy
doll_manage migrate
doll_manage import_catalog
doll_manage createsuperuser
doll_manage collectstatic --noinput
setfacl -R -m u:www-data:rX /var/lib/dolldocument/static
```

后台使用 Django Unfold；升级主题后安装新版 `backend/requirements.txt` 并重新运行 `collectstatic`，由同源 `/static/` 提供样式、图标和脚本。主题不需要数据库迁移。保留默认 Django 登录、用户权限及图片上传逻辑。

本站 HSTS 不启用 `includeSubDomains` 或 `preload`，避免替其他主机声明强制 HTTPS；Django 会给出相应 W005/W021 提示。

4. 安装 [systemd 示例](../deploy/dolldocument.service)，确认回环端口 `127.0.0.1:8041` 未占用。运行 `systemctl daemon-reload` 并启动该 unit。合入现有反代的[站点配置](../deploy/nginx.conf.example)，复用现有 TLS 和 HTTP→HTTPS 策略，运行 `nginx -t` 后再 reload。不覆盖其他站点配置。反代应保留 Host、可信地覆盖 X-Forwarded-Proto，不能公网直连 Gunicorn，也不要缓存身份、个人方案或 Admin。示例用两个同步 worker 和 6 MiB 请求上限；后续依据内存、SQLite 写锁和延迟监测调整。
5. 验证 HTTPS 首页、API 、浏览原图、Admin 上传和独立会话回读；应由 `/api/v2/catalog/{id}/image/` 返回图片。监控日志、数据库大小和磁盘，定期运行 `manage.py clearsessions`。

## 从第一阶段 SQLite 升级到 API v2

先在隔离副本按[迁移报告](phase2.md#已执行的验收)演练，正式发布前停服务并暂停入口写入。执行[日常备份与恢复](#日常备份与恢复)中的快照与校验，另跑 `PRAGMA foreign_key_check;`（预期无输出）。用新 release 执行 `migrate` 和 `collectstatic`，将 Vue、Django 和 Nginx `/api/v2/login/` 限流规则成套切换。不要对原地升级库重播种；校验图片、方案、权限和代理后再开放写入。出现迁移异常先查明旧引用，不用 `--fake` 绕过。

`0003` 的回滚是恢复升级前 SQLite 和对应旧 release / Nginx 配置，而不是 `migrate catalog 0002`。如果已经开放 v2 写入，先保存新版库并单独对账新的方案、图片和编辑；不要直接把快照覆盖到仍在使用的数据库路径。建议短期保持维护窗口直至验收通过，避免双向数据合并。

## 从旧图片路径版升级

停写并备份**旧 SQLite 和旧媒体目录**。设置 `DOLL_MEDIA_ROOT` 为实际旧上传目录；保留原图来源（完整 Git 历史或独立种子包），运行 `migrate`。迁移 0002 先把现有图片逐条写入数据库（已有上传优先于历史原图），再删除旧路径字段；缺失、损坏的图片会令整次迁移失败，不跳过也不删旧文件。核对已存在记录、上传图片、原图和用户方案，再移除生产旧媒体挂载或代理规则。迁移不可逆；回滚到路径版用迁移前配套快照。

## 日常备份与恢复

新版 **SQLite 备份已包含图鉴、原图、上传图片和搭配**。数据库与静态发布目录必须分开，不纳入 Git、构建产物或 `rsync --delete`。升级前停此应用并备份；新 release 跑 `migrate`、`collectstatic`；不要重播种子。避免直接复制运行中的 SQLite 主文件，用 SQLite backup API 或 CLI：

```sh
umask 077
backup="/var/backups/dolldocument/$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 0700 "$backup"
sqlite3 /var/lib/dolldocument/db/db.sqlite3 ".backup $backup/db.sqlite3"
sqlite3 "$backup/db.sqlite3" 'PRAGMA integrity_check;'  # 预期 ok
readlink -f /srv/dolldocument/current > "$backup/release-path"
(cd "$backup" && sha256sum db.sqlite3 release-path > SHA256SUMS)
```

密钥与 env 单独加密保存，备份与匹配的应用版本配套保存。恢复前校验散列与完整性；停止本服务，改名留存原整个 db 目录（包括 sidecar），创建空目录并恢复备份文件，按原应用权限设为用户可写。启动匹配 release，验证图鉴、图片与方案。恢复时不需要单独的媒体目录（除非恢复的是旧路径版快照）。

回滚前先另备当前状态；仅当 schema 兼容时才直接切回旧 release，否则恢复配套快照，之后的写入不会自动合并。若从首次迁入的自托管站退回旧 Cloudflare 发布，按批准流程恢复旧路由；新账号、图片和方案不会回流。旧发布代码可从迁移前 `d8ee67f` 在独立工作树取回，不覆盖新状态。
